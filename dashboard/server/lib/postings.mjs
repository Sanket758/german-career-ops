/**
 * postings.mjs — the dashboard's posting model.
 *
 * One posting is assembled from up to four files:
 *   reports/<n>-<slug>-<date>.md      evaluation (score, analysis) — source of truth
 *   data/applications.md              status + notes — source of truth
 *   data/daily-scans/<date>.results.json  location, posting age, provider
 *   output/*                          generated CV / cover letter files
 *
 * Report numbers are not unique across time (two campaigns can both have a
 * report 12), so joins use the report filename or the posting URL first and
 * only fall back to company + role fuzzy matching.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DIR, FILE, relativeToProject } from './paths.mjs';
import { loadReports, scoreBand } from './reports.mjs';
import {
  getLiveness,
  LIVENESS_FILE,
  livenessAgeDays as ageOfLiveness,
  readLiveness,
} from './liveness.mjs';
import { readApplications } from '../../../scripts/lib/tracker-store.mjs';
import {
  normalizeCompany,
  parseScore,
  roleMatches,
} from '../../../scripts/lib/tracker-rules.mjs';
import { jobFingerprint } from '../../../scripts/lib/jd-fingerprint.mjs';

const DAY_MS = 86_400_000;
const TODAY = () => new Date().toISOString().slice(0, 10);

// The join re-reads four directories and the tracker on every request. Keep
// the assembled value briefly; the fingerprint catches external edits and the
// invalidation hook catches writes made through this process.
const CACHE_TTL_MS = 1500;
let postingsCache = null;

/** Lowercase alphanumeric identity used for file and company matching. */
export function slugify(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeUrl(value) {
  return String(value ?? '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
}

/**
 * Only http(s) reaches the DOM as a link. A tracker row or scan payload is
 * outside input, and `javascript:` in an href is not a link this UI wants.
 */
function safeUrl(value) {
  const url = String(value ?? '').trim();
  return /^https?:\/\//i.test(url) ? url : '';
}

function shortHash(value) {
  let hash = 0;
  for (let i = 0; i < String(value).length; i += 1) {
    hash = (hash * 31 + String(value).charCodeAt(i)) >>> 0;
  }
  return hash.toString(36);
}

function daysBetween(from, to = TODAY()) {
  if (!from) return null;
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, Math.round((end - start) / DAY_MS));
}

/**
 * Latest daily scan: its per-URL metadata plus a digest for the Scans view.
 * @returns {{rows: Map<string,object>, scans: object[]}}
 */
export function loadScanData() {
  const rows = new Map();
  const scans = [];
  if (!fs.existsSync(DIR.dailyScans)) return { rows, scans };

  const files = fs
    .readdirSync(DIR.dailyScans)
    .filter((name) => name.endsWith('.results.json'))
    .sort()
    .reverse();

  for (const name of files) {
    const file = path.join(DIR.dailyScans, name);
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    if (!Array.isArray(parsed)) continue;
    const date = name.replace('.results.json', '');
    const providers = {};
    for (const row of parsed) {
      const provider = row.provider || row.source || 'unknown';
      providers[provider] = (providers[provider] || 0) + 1;
      const key = normalizeUrl(row.url);
      if (!key) continue;
      // The first file read is the newest; older scans only fill gaps.
      if (!rows.has(key)) {
        rows.set(key, {
          scanDate: date,
          location: row.location || '',
          postedDate: row.date || '',
          ageDays: typeof row.ageDays === 'number' ? row.ageDays : daysBetween(row.date),
          provider,
          scanNotes: row.notes || '',
        });
      }
    }
    scans.push({
      date,
      file: relativeToProject(file),
      discovered: parsed.length,
      providers,
    });
  }
  return { rows, scans };
}

/**
 * Deterministic pre-scores written by `npm run jds:fetch -- --score`.
 * @returns {Map<string,object>} keyed by URL
 */
export function loadScoreIndex() {
  const index = new Map();
  if (!fs.existsSync(DIR.jobDescriptions)) return index;
  const files = fs
    .readdirSync(DIR.jobDescriptions)
    .filter((name) => name.endsWith('-scores.json'))
    .sort()
    .reverse();
  for (const name of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(DIR.jobDescriptions, name), 'utf8'));
      for (const row of parsed.scored || []) {
        const key = normalizeUrl(row.url);
        if (key && !index.has(key)) index.set(key, row);
      }
      break;
    } catch {
      // Try the next file.
    }
  }
  return index;
}

/** Every generated file in output/, with an API URL for opening it. */
export function loadOutputFiles() {
  if (!fs.existsSync(DIR.output)) return [];
  return fs
    .readdirSync(DIR.output)
    .filter((name) => /\.(pdf|md|html|txt)$/i.test(name))
    .map((name) => {
      const file = path.join(DIR.output, name);
      try {
        const stat = fs.statSync(file);
        if (!stat.isFile()) return null;
        return {
          filename: name,
          path: file,
          displayPath: relativeToProject(file),
          url: `/api/output-files/${encodeURIComponent(name)}`,
          size: stat.size,
          modified: stat.mtime.toISOString(),
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.modified.localeCompare(a.modified));
}

function packageKind(filename) {
  const lower = filename.toLowerCase();
  if (lower.startsWith('cv-')) return 'cv';
  if (lower.startsWith('cover-letter-')) return 'cover-letter';
  return 'other';
}

/**
 * Attach the output files that belong to one company.
 * `fileKeys` is a per-build Map of filename → slug so the same 12 files are
 * not slugified again for every posting.
 */
function filesForCompany(company, outputFiles, fileKeys) {
  const companyKey = slugify(company);
  if (companyKey.length < 3) return [];
  return outputFiles.filter((file) => (fileKeys?.get(file) ?? slugify(file.filename)).includes(companyKey));
}

/**
 * Find the tracker row that represents a report.
 * @param {object} report
 * @param {object[]} rows
 * @param {Set<string>} claimed
 */
function findTrackerRow(report, rows, claimed) {
  const url = normalizeUrl(report.url);
  if (url) {
    const byUrl = rows.find((row) => !claimed.has(row.id) && normalizeUrl(row.job_url) === url);
    if (byUrl) return byUrl;
  }

  const reportFile = report.filename;
  const byFile = rows.find(
    (row) => !claimed.has(row.id) && String(row.report || '').includes(reportFile),
  );
  if (byFile) return byFile;

  const companyKey = normalizeCompany(report.company);
  return (
    rows.find((row) => {
      if (claimed.has(row.id)) return false;
      if (normalizeCompany(row.company) !== companyKey) return false;
      return roleMatches(row.role, report.role);
    }) || null
  );
}

function statusFromRow(row) {
  return row ? row.status : null;
}

/**
 * Find the tracker row a scan posting owns. A scan posting carries no report
 * file, so the posting URL is the only safe identity: company + role matching
 * there would paste one job's status onto a different job at the same company
 * (Clera lists several engineering roles). The URL is also what every writer
 * — the dashboard, the LinkedIn bridge, merge-tracker — stores in `job_url`.
 * @param {string} url
 * @param {object[]} rows
 * @param {Set<string>} claimed
 */
function findScanTrackerRow(url, rows, claimed) {
  const key = normalizeUrl(url);
  if (!key) return null;
  return rows.find((row) => !claimed.has(row.id) && normalizeUrl(row.job_url) === key) || null;
}

function livenessFor(url, store) {
  const entry = getLiveness(url, store);
  return {
    liveness: entry,
    livenessAgeDays: entry ? ageOfLiveness(entry) : null,
  };
}

function buildMeta(postings, scans) {
  const scanned = postings.filter((p) => p.origin !== 'tracker');
  const evaluated = postings.filter((p) => p.hasReport);
  const statusOf = (p) => p.status || 'Untriaged';
  const untriaged = scanned.filter((p) => {
    const s = statusOf(p);
    return s === 'Untriaged' || s === 'Evaluated';
  }).length;

  const sent = postings.filter((p) =>
    ['Applied', 'Responded', 'Interview', 'Offer', 'Rejected'].includes(p.status),
  );
  const responded = postings.filter((p) =>
    ['Responded', 'Interview', 'Offer', 'Rejected'].includes(p.status),
  );
  const interviews = postings.filter((p) => ['Interview', 'Offer'].includes(p.status));
  const offers = postings.filter((p) => p.status === 'Offer');

  const latestScan = scans[0] || null;
  return {
    generatedAt: new Date().toISOString(),
    today: TODAY(),
    counts: {
      evaluated: evaluated.length,
      scanned: scanned.length,
      apply: evaluated.filter((p) => p.band === 'apply').length,
      consider: evaluated.filter((p) => p.band === 'consider').length,
      pass: evaluated.filter((p) => p.band === 'pass').length,
      untriaged,
      tracked: postings.length,
      sent: sent.length,
      responded: responded.length,
      interviews: interviews.length,
      offers: offers.length,
      responseRate: sent.length ? Math.round((responded.length / sent.length) * 100) : null,
    },
    latestScan,
    scans,
    outputFolder: relativeToProject(DIR.output),
    reportsFolder: relativeToProject(DIR.reports),
  };
}

function dirFingerprint(dir) {
  if (!fs.existsSync(dir)) return '';
  return fs
    .readdirSync(dir)
    .sort()
    .map((name) => {
      try {
        const stat = fs.statSync(path.join(dir, name));
        return `${name}:${stat.mtimeMs}:${stat.size}`;
      } catch {
        return `${name}:missing`;
      }
    })
    .join('|');
}

function fileFingerprint(file) {
  try {
    const stat = fs.statSync(file);
    return `${stat.mtimeMs}:${stat.size}`;
  } catch {
    return '';
  }
}

function sourceFingerprint() {
  return JSON.stringify({
    reports: dirFingerprint(DIR.reports),
    scans: dirFingerprint(DIR.dailyScans),
    jds: dirFingerprint(DIR.jobDescriptions),
    output: dirFingerprint(DIR.output),
    tracker: fileFingerprint(FILE.applications),
    profile: fileFingerprint(FILE.profile),
    liveness: fileFingerprint(LIVENESS_FILE),
  });
}

/** Drop the assembled-postings cache after a known write. */
export function invalidatePostings() {
  postingsCache = null;
}

/**
 * Build every posting the dashboard knows about, ordered by score.
 * Cached for CACHE_TTL_MS while its source fingerprint is unchanged.
 * @returns {{postings: object[], meta: object}}
 */
export function buildPostings() {
  const fingerprint = sourceFingerprint();
  const now = Date.now();
  if (
    postingsCache &&
    postingsCache.fingerprint === fingerprint &&
    now - postingsCache.at < CACHE_TTL_MS
  ) {
    return postingsCache.value;
  }
  const value = buildPostingsUncached();
  postingsCache = { fingerprint, at: now, value };
  return value;
}

function buildPostingsUncached() {
  const reports = loadReports();
  const trackerRows = fs.existsSync(FILE.applications)
    ? readApplications(FILE.applications)
    : [];
  const { rows: scanRows, scans } = loadScanData();
  const scores = loadScoreIndex();
  const outputFiles = loadOutputFiles();
  const livenessStore = readLiveness();

  // Several reports can describe the same posting. Keep one canonical row so
  // the queue never shows two scores for one job. Older reports stay attached
  // as alternates and the row with a tracker entry wins over the newest.
  const groups = new Map();
  for (const report of reports) {
    const key = jobFingerprint(report);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(report);
  }
  const canonicalReports = [...groups.values()].map((group) => {
    const canonical = group.find((report) => trackerRows.some(
      (row) => normalizeUrl(row.job_url) === normalizeUrl(report.url),
    )) || group[0]; // loadReports() is newest-first
    return {
      ...canonical,
      duplicateReports: group
        .filter((report) => report !== canonical)
        .map((report) => ({
          reportNumber: report.number,
          reportFile: report.filename,
          date: report.date,
          score: report.score,
        })),
    };
  });

  const postings = [];
  const claimed = new Set();
  // Join keys are computed once instead of re-normalising every URL inside
  // the nested loops below (that was O(postings × scan rows)).
  const fileKeys = new Map(outputFiles.map((file) => [file, slugify(file.filename)]));
  const reportUrls = new Set(canonicalReports.map((report) => normalizeUrl(report.url)).filter(Boolean));
  const postingUrls = new Set();

  for (const report of canonicalReports) {
    const scan = scanRows.get(normalizeUrl(report.url)) || {};
    const score = scores.get(normalizeUrl(report.url));
    const trackerRow = findTrackerRow(report, trackerRows, claimed);
    if (trackerRow) claimed.add(trackerRow.id);

    const files = filesForCompany(report.company, outputFiles, fileKeys);
    if (trackerRow?.pdf && /\.pdf$/i.test(trackerRow.pdf)) {
      for (const file of outputFiles) {
        if (path.basename(file.path) === path.basename(trackerRow.pdf) && !files.includes(file)) {
          files.push(file);
        }
      }
    }

    const filtered = report.score === null ? score?.triageScore ?? null : null;
    const status = statusFromRow(trackerRow);

    postings.push({
      id: `r${String(report.number).padStart(3, '0')}`,
      origin: 'report',
      reportNumber: report.number,
      reportFile: report.filename,
      reportPath: report.reportPath,
      duplicateReports: report.duplicateReports || [],
      company: report.company,
      role: report.role,
      score: report.score,
      sortScore: report.score ?? filtered ?? 0,
      scoreNote: report.scoreNote,
      band: report.band,
      prescore: report.prescore,
      prescoreBand: score?.band || null,
      prescoreRows: report.prescoreRows,
      archetype: report.archetype,
      date: report.date,
      location: scan.location || report.location,
      seniority: report.seniority,
      domain: report.domain,
      function: report.function,
      teamSize: report.teamSize,
      tldr: report.tldr,
      legitimacy: report.legitimacy,
      confidence: report.confidence || score?.confidence || '',
      confidenceGaps: report.confidenceGaps,
      workAuth: report.workAuth,
      blueCardEligible: report.blueCardEligible,
      gaps: report.gaps,
      keywords: report.keywords,
      url: safeUrl(report.url),
      pdf: trackerRow?.pdf && trackerRow.pdf !== '❌' ? trackerRow.pdf : report.pdf,
      status,
      trackerId: trackerRow?.id || null,
      notes: trackerRow?.notes || '',
      appliedDate: trackerRow?.date || null,
      ageDays: scan.ageDays ?? daysBetween(scan.postedDate || report.date),
      postedDate: scan.postedDate || report.date,
      provider: scan.provider || '',
      hasReport: true,
      jdPath: score?.file ? relativeToProject(score.file) : '',
      packageFiles: files,
      reportAvailable: true,
      jdAvailable: Boolean(score?.file && fs.existsSync(score.file)),
      ...livenessFor(report.url, livenessStore),
    });
    const reportKey = normalizeUrl(report.url);
    if (reportKey) postingUrls.add(reportKey);
  }

  // Scan rows without an evaluation are still worth triaging, with their
  // deterministic pre-score shown as such, never as a holistic score.
  for (const [url, scan] of scanRows) {
    if (reportUrls.has(url) || postingUrls.has(url)) continue;
    const score = scores.get(url);
    if (!score) continue;
    // Joining the tracker here is what makes triage on a scan posting stick:
    // the status pill, notes and tracker row all survive a refresh, and the
    // claimed row is not re-emitted as a duplicate tracker posting below.
    const trackerRow = findScanTrackerRow(score.url || url, trackerRows, claimed);
    if (trackerRow) claimed.add(trackerRow.id);

    const files = filesForCompany(score.company, outputFiles, fileKeys);
    if (trackerRow?.pdf && /\.pdf$/i.test(trackerRow.pdf)) {
      for (const file of outputFiles) {
        if (path.basename(file.path) === path.basename(trackerRow.pdf) && !files.includes(file)) {
          files.push(file);
        }
      }
    }

    postings.push({
      id: `s${shortHash(url || score.url || score.title)}`,
      origin: 'scan',
      reportNumber: null,
      reportFile: '',
      reportPath: '',
      duplicateReports: [],
      company: score.company,
      role: score.title,
      score: null,
      sortScore: score.triageScore ?? 0,
      scoreNote: 'Not evaluated yet — deterministic pre-score only',
      band: 'unscored',
      prescore: score.triageScore ?? null,
      prescoreBand: score.band || null,
      prescoreRows: [],
      archetype: '',
      date: scan.scanDate,
      location: scan.location,
      seniority: '',
      domain: '',
      function: '',
      teamSize: '',
      tldr: '',
      legitimacy: '',
      confidence: score.confidence || '',
      confidenceGaps: [],
      workAuth: '',
      blueCardEligible: false,
      gaps: [],
      keywords: [],
      url: safeUrl(score.url || url),
      pdf: trackerRow?.pdf && trackerRow.pdf !== '❌' ? trackerRow.pdf : '',
      status: statusFromRow(trackerRow),
      trackerId: trackerRow?.id || null,
      notes: trackerRow?.notes || '',
      appliedDate: trackerRow?.date || null,
      ageDays: scan.ageDays,
      postedDate: scan.postedDate,
      provider: scan.provider,
      hasReport: false,
      jdPath: score.file ? relativeToProject(score.file) : '',
      packageFiles: files,
      reportAvailable: false,
      jdAvailable: Boolean(score.file && fs.existsSync(score.file)),
      ...livenessFor(score.url || url, livenessStore),
    });
    postingUrls.add(url);
  }

  // Tracker rows the reports do not cover (history, LinkedIn applies).
  for (const row of trackerRows) {
    if (claimed.has(row.id)) continue;
    const score = parseScore(row.score);
    postings.push({
      id: `t${row.id}`,
      origin: 'tracker',
      reportNumber: null,
      reportFile: '',
      reportPath: '',
      duplicateReports: [],
      company: row.company || '(company missing)',
      role: row.role || '(role missing)',
      score: score > 0 ? score : null,
      sortScore: score,
      scoreNote: row.score && score === 0 ? row.score : '',
      band: scoreBand(score > 0 ? score : null),
      prescore: null,
      prescoreBand: null,
      prescoreRows: [],
      archetype: '',
      date: row.date || '',
      location: '',
      seniority: '',
      domain: '',
      function: '',
      teamSize: '',
      tldr: '',
      legitimacy: '',
      confidence: '',
      confidenceGaps: [],
      workAuth: '',
      blueCardEligible: false,
      gaps: [],
      keywords: [],
      url: safeUrl(row.job_url),
      pdf: row.pdf || '',
      status: row.status || null,
      trackerId: row.id,
      notes: row.notes || '',
      appliedDate: ['Applied', 'Responded', 'Interview', 'Offer', 'Rejected'].includes(row.status)
        ? row.date || null
        : null,
      ageDays: daysBetween(row.date),
      postedDate: row.date || '',
      provider: '',
      hasReport: false,
      jdPath: '',
      packageFiles: filesForCompany(row.company, outputFiles, fileKeys),
      reportAvailable: false,
      jdAvailable: false,
      ...livenessFor(row.job_url, livenessStore),
    });
  }

  postings.sort(
    (a, b) =>
      b.sortScore - a.sortScore ||
      (a.company || '').localeCompare(b.company || '') ||
      (a.role || '').localeCompare(b.role || ''),
  );

  return { postings, meta: buildMeta(postings, scans) };
}
