/**
 * workflow-core.mjs — pure helpers for the one-go application workflow.
 *
 * No I/O here: every function takes strings/objects and returns data, so the
 * orchestrator's decisions can be unit tested without network, browser or
 * writes to user-owned files.
 */

import {
  buildTitleFilter,
  buildLocationFilter,
  buildTitleLocationFilter,
} from './role-filter.mjs';

export function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'unknown';
}

/**
 * Parse the pending section of data/pipeline.md.
 * The scanner writes "## Pendientes"; the mode doc documents "## Pending".
 * Both are accepted, along with bare URLs, `[!]` error lines, and `[x]`
 * processed lines (returned so the caller can detect already-done URLs).
 */
export function parseInbox(text) {
  const items = [];
  let section = '';

  for (const line of String(text || '').split('\n')) {
    const heading = line.match(/^\s*##\s+(.+?)\s*$/);
    if (heading) {
      const name = heading[1].toLowerCase();
      section = /pendientes|pending/i.test(name)
        ? 'pending'
        : /processed|procesados/i.test(name)
          ? 'processed'
          : '';
      continue;
    }
    if (!section) continue;

    const checkbox = line.match(/^\s*-\s*\[([ x!])\]\s*(.+)$/i);
    const bare = !checkbox && line.match(/^\s*(https?:\/\/\S+)\s*$/i);
    if (!checkbox && !bare) continue;

    const flag = checkbox ? checkbox[1].trim().toLowerCase() : ' ';
    const rest = checkbox ? checkbox[2] : bare[1];
    const urlMatch = rest.match(/https?:\/\/\S+/);
    if (!urlMatch) continue;
    const url = urlMatch[0].replace(/[),.]+$/, '');
    const tail = rest.slice(rest.indexOf(url) + url.length);
    const parts = tail.split('|').map((p) => p.trim()).filter(Boolean);
    const isField = (v) => v && !/^(UNRESOLVED|PENDING|—|-|Error:)\b/i.test(v);

    items.push({
      url,
      company: isField(parts[0]) ? parts[0] : '',
      role: isField(parts[1]) ? parts[1] : '',
      note: tail.trim(),
      state: flag === 'x' ? 'processed' : flag === '!' ? 'error' : 'pending',
      section,
      raw: line,
    });
  }
  return items;
}

/** Extract a numeric A-F score from a report header. */
export function parseScore(text) {
  const m = String(text || '').match(/(?:\*\*)?Score:(?:\*\*)?\s*([\d.]+)\s*\/\s*5/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/** Parse the pipe table in data/applications.md (read-only). */
export function parseTrackerRows(text) {
  const rows = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.startsWith('|')) continue;
    const parts = line.split('|').map((p) => p.trim());
    if (parts.length < 9) continue;
    const num = Number(parts[1]);
    if (!Number.isFinite(num) || num <= 0) continue;
    rows.push({
      num,
      date: parts[2],
      company: parts[3],
      role: parts[4],
      score: parts[5],
      status: parts[6],
      pdf: parts[7],
      report: parts[8],
      notes: parts[9] || '',
    });
  }
  return rows;
}

export function allocateIds(max, count) {
  return Array.from({ length: count }, (_, i) => max + 1 + i);
}

/** Conventional, distinct artifact paths for one candidate. */
export function artifactNames(company, date, discriminator) {
  const slug = slugify(company) + (discriminator ? `-${discriminator}` : '');
  return {
    cvPdf: `output/cv-${slug}-${date}.pdf`,
    letterMd: `output/cover-letter-${slug}-${date}.md`,
    letterPdf: `output/cover-letter-${slug}-${date}.pdf`,
  };
}

/** Build the title/location predicates once from portals.yml config. */
export function makeFitGates(portalsConfig = {}) {
  return {
    titleOk: buildTitleFilter(portalsConfig.title_filter),
    locationOk: buildLocationFilter(portalsConfig.location_filter),
    titleLocationOk: buildTitleLocationFilter(portalsConfig.location_filter),
  };
}

/**
 * The seniority gate. portals.yml has no seniority negatives, so this one rule
 * lives here rather than as another config keyword list.
 * "Member of Technical Staff" is an IC title at some labs, not a staff grade.
 */
const SENIOR_IC_TITLE = /\b(senior|sr\.?|staff)\b/i;

/** A different job family (people management / org leadership), never an IC one. */
const ORG_TITLE = /\b(lead|principal|director|manager|head\s+of|chief)\b/i;

const MTS_TITLE = /\bmember\s+of\s+technical\s+staff\b/i;

/** Paid full-time experience on record (config/profile.yml → master_profile). */
const DEFAULT_CANDIDATE_YEARS = 4;

/** True for the titles whose seniority the JD body may contradict. */
export function isSeniorIcTitle(title) {
  const value = String(title || '');
  return SENIOR_IC_TITLE.test(value) && !ORG_TITLE.test(value) && !MTS_TITLE.test(value);
}

/**
 * Minimum years of professional experience a JD asks for, or null when it
 * never states one. English and German phrasings both count; a range keeps
 * its lower bound ("3-5 years" → 3).
 * @param {string} jdText
 * @returns {number|null}
 */
export function extractRequiredYears(jdText) {
  const text = String(jdText || '');
  if (!text.trim()) return null;
  const lower = text.toLowerCase();
  const mention = /(\d+)\s*(\+|–|—|-|bis|to\b)?\s*(\d+)?\s*(?:years?|yrs?|jahre)\b/g;
  // A cue that the number is a *requirement*, not a passing mention of years:
  // a "+", a quantifier before it ("at least", "mind."), or an
  // experience word after it ("of experience", "Berufserfahrung").
  const cueBefore =
    /\b(?:at\s+least|minimum(?:\s+of)?|mindestens(?:\s+of)?|mind\.?|min\.?|more\s+than|über)\s*$/;
  const cueAfter =
    /^\s*(?:of\s+|in\s+|mit\s+|als\s+)?(?:(?:professional|relevant|hands[- ]on|commercial|work|industry|equivalent|solid)\s+){0,3}(?:berufserfahrung|experience|erfahrung)\b/;

  let need = null;
  for (const m of lower.matchAll(mention)) {
    const bound = Number(m[1]);
    const rangeEnd = m[3] ? Number(m[3]) : bound;
    const low = Math.min(bound, rangeEnd);
    const end = m.index + m[0].length;
    const cued =
      m[2] === '+' ||
      cueBefore.test(lower.slice(Math.max(0, m.index - 40), m.index)) ||
      cueAfter.test(lower.slice(end, end + 60));
    if (!cued) continue;
    need = need === null ? low : Math.min(need, low);
  }
  return need;
}

/**
 * CODE RED junior/mid gate, JD-aware. The title is only a signal: when the
 * description asks for at most the candidate's years on record, a "Senior"
 * title is a reachable mid-level posting and must not be skipped. Absent
 * evidence is needs-review, never a silent skip.
 * @param {string} title
 * @param {string} [jdText] the resolved job description, when there is one
 * @param {{candidateYears?: number}} [options]
 * @returns {{status: 'pass'|'skip'|'needs-review', reason: string}}
 */
export function classifySeniority(title, jdText = '', options = {}) {
  const candidateYears =
    Number(options.candidateYears) > 0 ? Number(options.candidateYears) : DEFAULT_CANDIDATE_YEARS;
  const value = String(title || '');
  if (MTS_TITLE.test(value)) return { status: 'pass', reason: 'ic-title' };
  if (ORG_TITLE.test(value)) return { status: 'skip', reason: 'seniority' };
  if (!SENIOR_IC_TITLE.test(value)) return { status: 'pass', reason: 'junior-mid' };

  const need = extractRequiredYears(jdText);
  if (need === null) return { status: 'needs-review', reason: 'seniority-unverified' };
  if (need <= candidateYears) return { status: 'pass', reason: `senior-title-${need}y-ask` };
  return { status: 'skip', reason: 'seniority' };
}

/**
 * Cheapest-first fit gate. Absent data is `needs-review`, never a silent skip.
 * Returns { status: 'pass' | 'skip' | 'needs-review', reason }.
 */
export function classifyFit(item, gates) {
  const title = String(item.role || '').trim();
  const location = String(item.location || '').trim();

  if (!title) return { status: 'needs-review', reason: 'role-unknown' };
  if (!gates.titleOk(title)) return { status: 'skip', reason: 'title' };
  if (!gates.titleLocationOk(title)) return { status: 'skip', reason: 'location-in-title' };
  if (location && !gates.locationOk(location)) return { status: 'skip', reason: 'location' };
  if (!location) return { status: 'needs-review', reason: 'location-missing' };
  return { status: 'pass', reason: 'fit-ok' };
}

/** Parse `check-liveness.mjs` stdout into a URL -> result map. */
export function parseLivenessOutput(output) {
  const result = {};
  for (const line of String(output || '').split('\n')) {
    const m = line.match(/^\s*[✅❌⚠️]+\s+(active|expired|uncertain)\s+(\S+)/i);
    if (m) result[m[2]] = m[1].toLowerCase();
  }
  return result;
}

/** Accept either the external humanizer tag or an explicitly approved hand pass. */
export function hasProseApproval(text) {
  return /<!--\s*(humanized|hand-written-approved)\b/i.test(String(text || ''));
}

/**
 * Pick a pre-built ATS-gated CV variant by role keywords. Caller may override
 * with an explicit path; `null` means the item must be BLOCKED, never guessed.
 */
export function selectCvVariant(role, variants = []) {
  const haystacks = [
    [/computer vision|perception|object detection|image|vision/i, /computer.?vision/i],
    [/data annotation|annotation|labelling|labeling/i, /data.?annotation/i],
    [/\bpython\b/i, /python/i],
    [/\bai\b|machine learning|\bml\b|\bllm\b|generative|agent/i, /ai[_ -]?engineer/i],
    [/software|developer|backend|full.?stack/i, /software/i],
  ];
  const name = String(role || '');
  for (const [roleRe, fileRe] of haystacks) {
    if (!roleRe.test(name)) continue;
    const match = variants.find((v) => fileRe.test(String(v)));
    if (match) return { path: match, reason: 'variant-matched' };
  }
  return { path: null, reason: 'no-variant-match' };
}

export function parsePdfInfo(output) {
  const m = String(output || '').match(/Pages:\s*(\d+)/i);
  return m ? Number(m[1]) : null;
}

/** cv-sync-check exits 0 on warnings — inspect the text, not the code. */
export function parseSyncCheck(output) {
  const lines = String(output || '').split('\n').filter((l) => /^\s*(ERROR|WARN):/i.test(l));
  return {
    clean: lines.length === 0,
    errors: lines.filter((l) => /ERROR:/i.test(l)),
    warnings: lines.filter((l) => /WARN:/i.test(l)),
  };
}

/** Parse the "📊 Pipeline Health: N errors, M warnings" summary line. */
export function parseVerifySummary(output) {
  const m = String(output || '').match(/Pipeline Health:\s*(\d+)\s+errors,\s*(\d+)\s+warnings/i);
  return m ? { errors: Number(m[1]), warnings: Number(m[2]) } : null;
}

/** Baseline-delta: the repository already has pre-existing verify errors. */
export function diffVerify(beforeOutput, afterOutput) {
  const before = parseVerifySummary(beforeOutput);
  const after = parseVerifySummary(afterOutput);
  if (!before || !after) return { ok: false, reason: 'verify-summary-missing' };
  const newErrors = after.errors - before.errors;
  const newWarnings = after.warnings - before.warnings;
  return {
    ok: newErrors <= 0,
    before,
    after,
    newErrors,
    newWarnings,
    reason: newErrors <= 0
      ? `no new errors (baseline ${before.errors}, now ${after.errors})`
      : `new errors introduced by this run: ${newErrors}`,
  };
}

/**
 * One staged tracker row. TSV columns follow the repo's existing convention:
 * id, date, company, role, status, score, pdf, report, notes.
 */
export function buildTsvRow({ id, date, company, role, score, report, cvPdf, notes = '' }) {
  const num = (String(report || '').match(/(?:^|\/)(\d+)-/) || [])[1] || '';
  const reportLink = num ? `[${num}](${report})` : report;
  return [
    id,
    date,
    company,
    role,
    'Evaluated',
    score,
    cvPdf,
    reportLink,
    notes,
  ].join('\t');
}

/** Final line written to the Processed section of data/pipeline.md. */
export function finalizeLine(item) {
  const num = (String(item.report || '').match(/(?:^|\/)(\d+)-/) || [])[1] || 'N/A';
  const pdf = item.cvPdf && item.letterPdf ? '✅' : '❌';
  return `- [x] #${num} | ${item.url} | ${item.company || 'UNKNOWN'} | ${item.role || 'UNKNOWN'} | ${item.score}/5 | PDF ${pdf}`;
}

/**
 * Single readiness decision function. `facts` are already-resolved booleans;
 * all failures are collected before the verdict is assigned.
 */
export function evaluateReadiness(facts = {}) {
  const reasons = [];
  if (!facts.reportExists) reasons.push('report-missing');
  else if (facts.score === null || facts.score === undefined) reasons.push('score-missing');
  else if (facts.score < facts.minScore) reasons.push(`score-below-${facts.minScore}`);

  if (facts.expired) reasons.push('posting-expired');
  if (facts.fit && facts.fit.status === 'skip') reasons.push(`fit-${facts.fit.reason}`);
  if (facts.fit && facts.fit.status === 'needs-review') reasons.push(`fit-${facts.fit.reason}`);
  if (facts.clearanceRequired) reasons.push('clearance-required');
  if (!facts.proseApproved) reasons.push('prose-not-approved');
  if (!facts.styleTagged) reasons.push('style-tag-missing');

  if (!facts.cvPdf || !facts.cvPdf.exists) reasons.push('cv-pdf-missing');
  else {
    if (facts.cvPdf.pages && facts.cvPdf.pages > (facts.maxCvPages ?? 2)) reasons.push('cv-pdf-too-many-pages');
    if (!facts.cvPdf.pages) reasons.push('cv-pdf-page-count-unknown');
    if (!facts.cvPdf.hasText) reasons.push('cv-pdf-no-text');
  }
  if (!facts.letterPdf || !facts.letterPdf.exists) reasons.push('letter-pdf-missing');
  else {
    if (facts.letterPdf.pages !== 1) reasons.push('letter-pdf-not-one-page');
    if (!facts.letterPdf.hasText) reasons.push('letter-pdf-no-text');
  }
  if (!facts.distinctNames) reasons.push('pdf-names-not-distinct');
  if (!facts.syncClean) reasons.push('resume-desync');
  if (!facts.verifyDeltaOk) reasons.push('new-verify-errors');
  if (!facts.stagedRow || !facts.mergeOk) reasons.push('tracker-not-merged');

  return { verdict: reasons.length ? 'BLOCKED' : 'READY', reasons };
}
