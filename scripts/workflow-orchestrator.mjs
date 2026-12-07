#!/usr/bin/env node
/**
 * workflow-orchestrator.mjs — deterministic phases of the one-go workflow.
 *
 * Phase order (agent fills the LLM gaps — see modes/workflow.md):
 *   init → preflight → scan → triage → [liveness] → prescore → record
 *        → pdf → readiness → finalize
 *
 * State lives in data/workflow-runs/<run-id>/. All writes are atomic. Child
 * scripts are spawned sequentially (repo rule: never parallel Playwright).
 */

import { spawn, spawnSync } from 'child_process';
import {
  existsSync, mkdirSync, readFileSync, writeFileSync, renameSync,
  readdirSync, copyFileSync, appendFileSync,
} from 'fs';
import { resolve, join, dirname, relative } from 'path';
import { fileURLToPath } from 'url';
import os from 'os';
import yaml from 'js-yaml';
import { loadResumeSource } from './resume-source.mjs';
import { isValidJobUrl } from './lib/scan-plan.mjs';
import { countDigestOffers } from './lib/digest.mjs';
import {
  parseInbox,
  parseScore,
  parseTrackerRows,
  allocateIds,
  artifactNames,
  makeFitGates,
  classifyFit,
  classifySeniority,
  isSeniorIcTitle,
  parseLivenessOutput,
  hasProseApproval,
  selectCvVariant,
  parsePdfInfo,
  parseSyncCheck,
  diffVerify,
  buildTsvRow,
  finalizeLine,
  evaluateReadiness,
} from './lib/workflow-core.mjs';
import { jobFingerprint, evaluatedFingerprints } from './lib/jd-fingerprint.mjs';
import { fetchJd } from './lib/jd-fetch.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RUNS_DIR = join(ROOT, 'data', 'workflow-runs');
const ADDITIONS_DIR = join(ROOT, 'batch', 'tracker-additions');
const INTEGRITY = ['verify-pipeline.mjs', 'normalize-statuses.mjs', 'dedup-tracker.mjs', 'merge-tracker.mjs'];

function usage() {
  console.log(`workflow-orchestrator — one-go application workflow

Usage:
  node scripts/workflow-orchestrator.mjs <phase> [options]

Phases:
  init        [--run-id=ID] [--max-items=N] [--min-score=X] [--max-cv-pages=N] [--dry-run] [--check-liveness] [--resume=ID]
  preflight   --run=ID
  scan        --run=ID
  triage      --run=ID
  liveness    --run=ID [--only=ID,ID]
  prescore    --run=ID --item=ID --jd=PATH
  record      --run=ID --item=ID --company=NAME --role=TITLE --score=N --report=PATH --letter-md=PATH
              [--location=CITY] [--jd=PATH] [--lang=en|de] [--clearance=clear|required] [--cv-pdf=PATH] [--hand-written-approved]
  pdf         --run=ID [--item=ID]
  readiness   --run=ID
  finalize    --run=ID
  status      --run=ID
  --help

Exit: 0 = ok, 1 = blocked item(s), 2 = usage/config error`);
}

function fail(message, code = 2) {
  console.error(`❌ ${message}`);
  process.exit(code);
}

function opts(argv) {
  const out = { _: [] };
  for (const arg of argv) {
    if (!arg.startsWith('--')) { out._.push(arg); continue; }
    const [key, ...rest] = arg.slice(2).split('=');
    out[key] = rest.length ? rest.join('=') : true;
  }
  return out;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function log(runDir, message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log(line);
  try { appendFileSync(join(runDir, 'run.log'), line + '\n'); } catch { /* init has no dir yet */ }
}

function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
  renameSync(tmp, path);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function runDirFor(runId) {
  return join(RUNS_DIR, runId);
}

function loadRun(runId) {
  if (!runId) fail('--run=ID is required');
  const dir = runDirFor(runId);
  const manifestPath = join(dir, 'manifest.json');
  if (!existsSync(manifestPath)) fail(`run not found: ${runId}`);
  return { dir, manifest: readJson(manifestPath) };
}

function saveRun(dir, manifest, workOrder) {
  writeJsonAtomic(join(dir, 'manifest.json'), manifest);
  if (workOrder) writeJsonAtomic(join(dir, 'work-order.json'), workOrder);
}

function setPhase(manifest, name, status, detail = '') {
  manifest.phases[name] = { status, detail, at: new Date().toISOString() };
}

function child(command, args, options = {}) {
  return new Promise((resolveChild) => {
    const cwd = options.cwd || ROOT;
    const proc = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => { stdout += d; });
    proc.stderr.on('data', (d) => { stderr += d; });
    proc.on('error', (err) => resolveChild({ code: 1, stdout, stderr: stderr + err.message }));
    proc.on('close', (code) => resolveChild({ code: code ?? 1, stdout, stderr }));
  });
}

async function nodeScript(script, args = []) {
  return child(process.execPath, [join(ROOT, 'scripts', script), ...args]);
}

function hasTool(tool) {
  return spawnSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).status === 0;
}

function pdfFacts(relPath) {
  const abs = resolve(ROOT, relPath);
  if (!existsSync(abs)) return { exists: false, pages: null, hasText: false };
  const info = spawnSync('pdfinfo', [abs], { encoding: 'utf8' });
  const text = spawnSync('pdftotext', [abs, '-'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  return {
    exists: true,
    pages: parsePdfInfo(info.stdout || ''),
    hasText: Boolean((text.stdout || '').trim()),
  };
}

function unique(items) {
  const seen = new Set();
  return items.filter((item) => !seen.has(item.url) && seen.add(item.url));
}

/** Paid full-time years on record — the bar a "Senior" title must clear. */
function candidateYears() {
  const profilePath = join(ROOT, 'config', 'profile.yml');
  if (!existsSync(profilePath)) return 4;
  try {
    const profile = yaml.load(readFileSync(profilePath, 'utf8')) || {};
    const years = Number(profile?.master_profile?.years_relevant);
    return years > 0 ? years : 4;
  } catch {
    return 4;
  }
}

/** filename-safe slug matching fetch-jds.mjs's archive naming. */
function jdSlug(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/[/\\:*?"<>|\n\r\t]/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 90) || 'untitled';
}

/** Index the JD archive by posting URL (frontmatter), so triage reuses downloads. */
function jdArchiveByUrl() {
  const dir = join(ROOT, 'data', 'job-descriptions');
  const byUrl = new Map();
  if (!existsSync(dir)) return byUrl;
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.md')).sort()) {
    try {
      const head = readFileSync(join(dir, name), 'utf8').slice(0, 4000);
      const m = head.match(/^url:\s*"?(.+?)"?\s*$/m);
      if (m) byUrl.set(m[1].trim(), join(dir, name));
    } catch {
      // Unreadable archive entries are simply not reused.
    }
  }
  return byUrl;
}

/** Archive file body, frontmatter stripped. */
function readJdFile(filePath) {
  const text = readFileSync(filePath, 'utf8');
  const stripped = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  return stripped.trim();
}

async function pool(items, concurrency, worker) {
  const out = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await worker(items[i], i);
    }
  });
  await Promise.all(runners);
  return out;
}

/**
 * Resolve JD text for the rows whose title alone would have decided them.
 * Archive first, bounded network fetch second (concurrency 4), cached under
 * the same data/job-descriptions/ conventions fetch-jds.mjs writes so later
 * phases and the dashboard reuse it.
 * @returns {Promise<Map<string,{text: string, file: string}>>} URL → description + repo-relative path
 */
async function resolveSeniorityJds(rows, date) {
  const archive = jdArchiveByUrl();
  const wanted = rows.filter((row) => isValidJobUrl(row.url) && isSeniorIcTitle(row.role));
  const resolved = new Map();

  await pool(wanted, 4, async (row) => {
    const hit = archive.get(row.url.trim());
    if (hit) {
      resolved.set(row.url, { text: readJdFile(hit), file: relative(ROOT, hit) });
      return;
    }
    const jd = await fetchJd(row.url);
    if (!jd.text) {
      resolved.set(row.url, { text: '', file: '' });
      return;
    }
    const dir = join(ROOT, 'data', 'job-descriptions');
    mkdirSync(dir, { recursive: true });
    const base = `${jdSlug(row.company)}_${jdSlug(row.role)}_${date}`;
    let file = join(dir, `${base}.md`);
    for (let n = 2; existsSync(file); n += 1) file = join(dir, `${base}-${n}.md`);
    const front = [
      '---',
      `title: "${String(row.role || '').replace(/"/g, '\\"')}"`,
      `company: "${String(row.company || '').replace(/"/g, '\\"')}"`,
      `location: ""`,
      `posted: ""`,
      `date: ${date}`,
      `url: ${row.url}`,
      `provider: "triage"`,
      `jdChars: ${jd.chars}`,
      `jdMethod: "${jd.method}"`,
      '---',
      '',
      `# ${row.role}${row.company ? ` at ${row.company}` : ''}`,
      '',
    ].join('\n');
    writeFileSync(file, `${front}${jd.text}\n`, 'utf8');
    resolved.set(row.url, { text: jd.text, file: relative(ROOT, file) });
  });

  return resolved;
}

// ── init ──────────────────────────────────────────────────────────────────────
async function cmdInit(o) {
  const runId = o.resume || o['run-id'] || `${today().replace(/-/g, '')}-${String(new Date().getHours()).padStart(2, '0')}${String(new Date().getMinutes()).padStart(2, '0')}${String(new Date().getSeconds()).padStart(2, '0')}`;
  const dir = runDirFor(runId);
  const manifestPath = join(dir, 'manifest.json');

  if (o.resume) {
    if (!existsSync(manifestPath)) fail(`cannot resume: no such run ${runId}`);
    console.log(`Resuming run ${runId}`);
    return;
  }
  if (existsSync(manifestPath)) fail(`run ${runId} already exists — use --resume=${runId}`);

  const maxItems = Number(o['max-items'] || 5);
  const minScore = Number(o['min-score'] || 3.0);
  const maxCvPages = Number(o['max-cv-pages'] || 2);
  if (!Number.isFinite(maxItems) || maxItems < 1 || !Number.isFinite(minScore) || maxCvPages < 1) {
    fail('invalid --max-items / --min-score / --max-cv-pages');
  }

  mkdirSync(dir, { recursive: true });
  const manifest = {
    runId,
    date: today(),
    createdAt: new Date().toISOString(),
    maxItems,
    minScore,
    maxCvPages,
    dryRun: Boolean(o['dry-run']),
    checkLiveness: Boolean(o['check-liveness']),
    phases: {},
    baseline: {},
    counts: {},
  };
  saveRun(dir, manifest, { runId, items: [] });
  writeFileSync(join(dir, 'run.log'), '', 'utf8');
  log(dir, `init: run ${runId} (dryRun=${manifest.dryRun}, maxItems=${maxItems}, minScore=${minScore})`);
  console.log(`Run directory: ${dir}`);
}

// ── preflight ─────────────────────────────────────────────────────────────────
async function cmdPreflight(o) {
  const { dir, manifest } = loadRun(o.run);
  const required = [
    'data/pipeline.md', 'data/applications.md', 'portals.yml',
    'config/profile.yml', 'cv.md', 'templates/states.yml',
  ];
  const missing = required.filter((p) => !existsSync(resolve(ROOT, p)));
  if (missing.length) fail(`missing required files: ${missing.join(', ')}`);

  const doctor = await nodeScript('doctor.mjs');
  const sync = await nodeScript('cv-sync-check.mjs');
  const verify = await nodeScript('verify-pipeline.mjs');
  writeFileSync(join(dir, 'preflight-doctor.log'), doctor.stdout + doctor.stderr, 'utf8');
  writeFileSync(join(dir, 'preflight-sync.log'), sync.stdout + sync.stderr, 'utf8');
  writeFileSync(join(dir, 'preflight-verify.log'), verify.stdout + verify.stderr, 'utf8');

  manifest.baseline = {
    doctor: { code: doctor.code, lines: (doctor.stdout + doctor.stderr).split('\n').filter((l) => /^\s*[✗]/.test(l)).length },
    sync: parseSyncCheck(sync.stdout + sync.stderr),
    verifyOutput: verify.stdout + verify.stderr,
    poppler: hasTool('pdfinfo') && hasTool('pdftotext'),
  };
  setPhase(manifest, 'preflight', 'ok', `doctor issues=${manifest.baseline.doctor.lines}, sync errors=${manifest.baseline.sync.errors.length}, poppler=${manifest.baseline.poppler}`);
  saveRun(dir, manifest);
  log(dir, `preflight: doctor issues=${manifest.baseline.doctor.lines}, sync errors=${manifest.baseline.sync.errors.length}, warnings=${manifest.baseline.sync.warnings.length}, poppler=${manifest.baseline.poppler}`);
  console.log('Preflight recorded (baseline issues are not fatal; new issues block readiness).');
}

// ── scan ──────────────────────────────────────────────────────────────────────
async function cmdScan(o) {
  const { dir, manifest } = loadRun(o.run);
  if (!manifest.phases.preflight || manifest.phases.preflight.status !== 'ok') fail('run preflight first');

  const args = ['--date', manifest.date];
  if (manifest.dryRun) args.push('--dry-run');
  const result = await nodeScript('scan.mjs', args);
  writeFileSync(join(dir, 'scan.log'), (result.stdout || '') + (result.stderr || ''), 'utf8');

  const digest = join(ROOT, 'data', 'daily-scans', `${manifest.date}.tsv`);
  let newOffers = 0;
  if (existsSync(digest)) {
    // Digest TSV rows are date-first with the URL in column 5 (index 5).
    // Testing /^https?:\/\// on the whole line silently yielded 0 for every run.
    newOffers = countDigestOffers(readFileSync(digest, 'utf8'));
  }
  manifest.counts.scanNewOffers = newOffers;
  setPhase(manifest, 'scan', result.code === 0 ? 'ok' : 'error', `exit=${result.code}, newOffers=${newOffers}`);
  saveRun(dir, manifest);
  log(dir, `scan: exit=${result.code}, new offers in daily digest=${newOffers}`);
}

// ── triage ────────────────────────────────────────────────────────────────────
async function cmdTriage(o) {
  const { dir, manifest } = loadRun(o.run);
  if (!manifest.phases.scan) fail('run scan first');
  if (!manifest.baseline || Object.keys(manifest.baseline).length === 0) fail('run preflight first');

  const config = yaml.load(readFileSync(join(ROOT, 'portals.yml'), 'utf8'));
  const gates = makeFitGates(config || {});
  const inbox = parseInbox(readFileSync(join(ROOT, 'data', 'pipeline.md'), 'utf8'));
  const processed = new Set(inbox.filter((i) => i.state === 'processed').map((i) => i.url));
  const apps = readFileSync(join(ROOT, 'data', 'applications.md'), 'utf8');
  const knownUrls = new Set([...apps.matchAll(/https?:\/\/\S+/g)].map((m) => m[0]));
  const evaluated = evaluatedFingerprints(join(ROOT, 'reports'));
  const trackerMax = Math.max(0, ...parseTrackerRows(apps).map((r) => r.num));
  const years = candidateYears();

  // "Senior" in a title is only a signal; the JD body is the authority. Read
  // the description of every senior-IC candidate before classifying, so a
  // reachable years requirement is not skipped on the title alone.
  const jdTexts = await resolveSeniorityJds(
    unique(inbox.filter((i) => i.state === 'pending' || i.state === 'error')),
    manifest.date,
  );

  const items = [];
  let selected = 0;
  for (const row of unique(inbox.filter((i) => i.state === 'pending' || i.state === 'error'))) {
    if (!isValidJobUrl(row.url)) {
      items.push({
        id: items.length + 1,
        url: row.url, company: row.company, role: row.role, note: row.note, raw: row.raw,
        fit: { status: 'skip', reason: 'missing-url' }, liveness: null, status: 'skip',
        reasons: ['missing-url'],
      });
      continue;
    }
    // A posting that already has a report (or a tracker row) must not be
    // scored again — the fingerprint ignores query strings and trailing
    // slashes, so re-scans of the same URL are skipped deterministically.
    const fingerprint = jobFingerprint(row);
    const alreadyEvaluated = evaluated.has(fingerprint);
    const alreadyTracked = processed.has(row.url) || knownUrls.has(row.url);
    if (alreadyEvaluated || alreadyTracked) {
      items.push({
        id: items.length + 1,
        url: row.url, company: row.company, role: row.role, note: row.note, raw: row.raw,
        fit: { status: 'skip', reason: alreadyEvaluated ? 'already-evaluated' : 'already-tracked' },
        liveness: null, status: 'skip', reasons: [alreadyEvaluated ? 'already-evaluated' : 'already-tracked'],
      });
      continue;
    }
    const expiredNote = /expired|no longer available|position has been filled/i.test(row.note);
    const jd = jdTexts.get(row.url) || { text: '', file: '' };
    const seniority = classifySeniority(row.role, jd.text, { candidateYears: years });
    let fit;
    if (expiredNote) fit = { status: 'skip', reason: 'expired-listing' };
    else if (seniority.status === 'skip') fit = { status: 'skip', reason: 'seniority' };
    else fit = classifyFit(row, gates);
    // A senior-IC title whose description could not be read stays
    // needs-review even when the inbox line already carries a location.
    if (seniority.status === 'needs-review' && fit.status === 'pass') {
      fit = { status: 'needs-review', reason: seniority.reason };
    }
    // The JD's years requirement is the evidence a reviewer needs: keep it on
    // the item instead of dropping it once the title is overruled.
    const seniorityEvidence = seniority.reason.startsWith('senior-title-') ? [seniority.reason] : [];

    // A missing location is a review flag for the agent, not a reason to
    // select nothing: the JD (not the inbox line) is authoritative.
    let status = fit.status === 'skip' ? 'skip' : 'selected';
    if (fit.status === 'needs-review' && fit.reason !== 'location-missing') status = 'needs-review';
    let reason = fit.reason;
    if (status !== 'skip' && selected >= manifest.maxItems) {
      status = 'deferred';
      reason = 'max-items';
    }
    if (status === 'selected') selected += 1;

    items.push({
      id: items.length + 1,
      url: row.url,
      company: row.company,
      role: row.role,
      note: row.note,
      raw: row.raw,
      jd: jd.file || '',
      fit: { status: fit.status, reason: fit.reason },
      liveness: null,
      status,
      reasons: [reason, ...seniorityEvidence],
    });
  }

  manifest.trackerMax = trackerMax;
  manifest.counts.triage = {
    selected,
    skipped: items.filter((i) => i.status === 'skip').length,
    needsReview: items.filter((i) => i.status === 'needs-review').length,
    deferred: items.filter((i) => i.status === 'deferred').length,
  };
  setPhase(manifest, 'triage', 'ok', JSON.stringify(manifest.counts.triage));
  saveRun(dir, manifest, { runId: manifest.runId, items });
  log(dir, `triage: ${JSON.stringify(manifest.counts.triage)}`);
  console.log(`Selected ${selected} item(s); skipped ${manifest.counts.triage.skipped}; needs-review ${manifest.counts.triage.needsReview}.`);
}

// ── liveness (opt-in) ────────────────────────────────────────────────────────
async function cmdLiveness(o) {
  const { dir, manifest, workOrder } = loadRunWithOrder(o.run);
  const only = o.only ? new Set(String(o.only).split(',').map(Number)) : null;
  const targets = workOrder.items.filter((i) =>
    ['selected', 'needs-review'].includes(i.status) && (!only || only.has(i.id)));
  if (!targets.length) fail('no eligible items for liveness check');

  const urlFile = join(dir, 'liveness-urls.txt');
  writeFileSync(urlFile, targets.map((i) => i.url).join('\n') + '\n', 'utf8');
  const result = await child(process.execPath, [join(ROOT, 'scripts', 'check-liveness.mjs'), '--file', urlFile]);
  writeFileSync(join(dir, 'liveness.log'), (result.stdout || '') + (result.stderr || ''), 'utf8');
  const parsed = parseLivenessOutput(result.stdout);

  for (const item of targets) {
    const value = parsed[item.url] || 'uncertain';
    item.liveness = value;
    if (value === 'expired') {
      item.status = 'skip';
      item.reasons.push('posting-expired');
    } else if (value === 'uncertain') {
      item.status = 'needs-review';
      item.reasons.push('liveness-uncertain');
    }
  }
  setPhase(manifest, 'liveness', 'ok', `checked=${targets.length}`);
  saveRun(dir, manifest, workOrder);
  log(dir, `liveness: checked ${targets.length} URL(s)`);
}

// ── prescore (advisory pre-score + hard gates) ────────────────────────────────
async function cmdPrescore(o) {
  const { dir, manifest, workOrder } = loadRunWithOrder(o.run);
  const item = getItem(workOrder, o.item);
  const jdPath = resolve(ROOT, o.jd || '');
  if (!o.jd || !existsSync(jdPath)) fail(`--jd=PATH is required and must exist (got: ${o.jd || 'none'})`);

  const relOut = join('data', 'workflow-runs', manifest.runId, `prescore-${item.id}.json`);
  const args = ['--jd=' + o.jd, '--source=' + (item.url || '')];
  if (item.postedAt) args.push('--posted=' + item.postedAt);
  const result = await nodeScript('score-jd.mjs', [...args, '--json', '--out=' + relOut]);
  if (result.code !== 0) fail(`prescore failed: ${result.stderr || result.stdout}`);
  const scored = JSON.parse(readFileSync(resolve(ROOT, relOut), 'utf8'));

  item.prescore = relOut;
  item.prescoreScore = scored.triageScore;
  item.prescoreFamily = scored.family;
  item.prescoreConfidence = scored.confidence;
  if (scored.hardSkips.length) {
    const rules = [...new Set(scored.hardSkips.map((h) => h.rule))].join(', ');
    block(item, `hard-skip:${rules}`);
    log(dir, `prescore #${item.id}: BLOCKED by hard gate(s): ${rules}`);
    saveRun(dir, manifest, workOrder);
    console.error(`❌ Hard gate for #${item.id}: ${rules}. No evaluation or PDF produced.`);
    process.exitCode = 1;
    return;
  }
  log(dir, `prescore #${item.id}: score=${scored.triageScore} band=${scored.band} confidence=${scored.confidence}`);
  console.log(`Pre-score #${item.id}: ${scored.triageScore}/5 (${scored.band}), confidence ${scored.confidence} — advisory only.`);
  saveRun(dir, manifest, workOrder);
}

// ── record ────────────────────────────────────────────────────────────────────
async function cmdRecord(o) {
  const { dir, manifest, workOrder } = loadRunWithOrder(o.run);
  const item = getItem(workOrder, o.item);
  const required = ['company', 'role', 'score', 'report', 'letter-md'];
  for (const key of required) if (!o[key]) fail(`--${key} is required`);

  const report = String(o.report);
  if (!existsSync(resolve(ROOT, report))) fail(`report not found: ${report}`);
  const letterMd = String(o['letter-md']);
  if (!existsSync(resolve(ROOT, letterMd))) fail(`letter not found: ${letterMd}`);
  const parsedScore = parseScore(readFileSync(resolve(ROOT, report), 'utf8'));
  if (parsedScore === null) fail(`no **Score:** N/5 in report ${report}`);

  const approved = hasProseApproval(readFileSync(resolve(ROOT, letterMd), 'utf8'));
  if (!approved) fail(`letter has no humanized/hand-written-approved marker: ${letterMd}`);
  if (o['hand-written-approved'] && !/hand-written-approved/i.test(readFileSync(resolve(ROOT, letterMd), 'utf8'))) {
    fail('--hand-written-approved requires the marker in the letter');
  }

  const config = yaml.load(readFileSync(join(ROOT, 'portals.yml'), 'utf8')) || {};
  const gates = makeFitGates(config);
  // The JD is the authority on years: record takes --jd=PATH so a "Senior"
  // title can pass on its actual requirement instead of its label.
  let recordJdText = '';
  if (o.jd) {
    const jdPath = resolve(ROOT, String(o.jd));
    if (!existsSync(jdPath)) fail(`--jd file not found: ${o.jd}`);
    recordJdText = readJdFile(jdPath);
  }
  const seniority = classifySeniority(o.role, recordJdText, { candidateYears: candidateYears() });
  const fit = classifyFit({ role: o.role, location: o.location || '' }, gates);
  if (seniority.status === 'skip') fail(`role blocked by seniority gate: ${o.role}`);
  if (seniority.status === 'needs-review') {
    fail(`seniority unverified — pass --jd=PATH so the description's years requirement decides: ${o.role}`);
  }
  if (fit.status === 'skip') fail(`role blocked by fit gate (${fit.reason}): ${o.role} / ${o.location || 'no location'}`);
  if (fit.status === 'needs-review') fail('record requires --location verified from the JD when the inbox line had none');

  item.company = o.company;
  item.role = o.role;
  item.location = o.location || '';
  item.fit = { status: 'pass', reason: 'jd-verified' };
  item.score = Number(o.score) || parsedScore;
  item.report = report;
  item.letterMd = letterMd;
  item.lang = o.lang === 'de' ? 'de' : 'en';
  item.clearance = o.clearance === 'required' ? 'required' : 'clear';
  item.cvSourceOverride = o['cv-pdf'] ? String(o['cv-pdf']) : null;
  item.handWritten = Boolean(o['hand-written-approved']);
  item.status = 'drafted';
  item.reasons = [];
  saveRun(dir, manifest, workOrder);
  log(dir, `record #${item.id}: ${item.company} / ${item.role} score=${item.score} lang=${item.lang} clearance=${item.clearance}`);
}

// ── pdf ───────────────────────────────────────────────────────────────────────
function resolveVariantDir() {
  if (process.env.CAREER_OPS_CV_VARIANTS_DIR) return process.env.CAREER_OPS_CV_VARIANTS_DIR;
  try {
    const source = loadResumeSource();
    const candidate = join(source.projectRoot, 'pdfs');
    if (existsSync(candidate)) return candidate;
  } catch { /* configured source may be missing (known v3 path) */ }
  return join(os.homedir(), 'career-ops', 'resume-pdfs');
}

async function cmdPdf(o) {
  const { dir, manifest, workOrder } = loadRunWithOrder(o.run);
  if (manifest.dryRun) fail('pdf is a write phase — run without --dry-run');
  if (!manifest.baseline?.poppler) fail('poppler-utils missing (pdfinfo/pdftotext) — install before rendering PDFs');
  const targets = o.item
    ? [getItem(workOrder, o.item)]
    : workOrder.items.filter((i) => i.status === 'drafted');
  if (!targets.length) fail('no drafted items to render');

  const variantDir = resolveVariantDir();
  const variants = existsSync(variantDir)
    ? readdirSync(variantDir).filter((f) => f.toLowerCase().endsWith('.pdf')).map((f) => join(variantDir, f))
    : [];
  const companyCounts = new Map();
  for (const item of workOrder.items.filter((i) => ['drafted', 'pdf-ready'].includes(i.status))) {
    const key = item.company || 'unknown';
    companyCounts.set(key, (companyCounts.get(key) || 0) + 1);
  }

  for (const item of targets) {
    const key = item.company || 'unknown';
    const names = artifactNames(key, manifest.date, companyCounts.get(key) > 1 ? item.id : undefined);
    const cvSource = item.cvSourceOverride
      ? String(item.cvSourceOverride)
      : selectCvVariant(item.role, variants).path;
    if (!cvSource || !existsSync(resolve(ROOT, cvSource))) {
      block(item, 'cv-variant-missing');
      log(dir, `pdf #${item.id}: BLOCKED — no tailored CV variant for "${item.role}"`);
      process.exitCode = 1;
      continue;
    }
    if (!manifest.dryRun) {
      const target = resolve(ROOT, names.cvPdf);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(resolve(ROOT, cvSource), target);
    }
    const cv = pdfFacts(names.cvPdf);
    const letterPdfResult = await nodeScript('generate-cover-letter-pdf.mjs', [
      item.letterMd, names.letterPdf, `--lang=${item.lang || 'en'}`,
    ]);
    const letter = pdfFacts(names.letterPdf);
    if (letterPdfResult.code !== 0 || !cv.pages || cv.pages > (manifest.maxCvPages ?? 2)
      || letter.pages !== 1 || !cv.hasText || !letter.hasText) {
      block(item, 'pdf-verification-failed');
      log(dir, `pdf #${item.id}: BLOCKED — renderer/verification failed (cv=${JSON.stringify(cv)}, letter=${JSON.stringify(letter)}, rendererExit=${letterPdfResult.code})`);
      process.exitCode = 1;
      continue;
    }
    item.cvPdf = names.cvPdf;
    item.cvSource = cvSource;
    item.letterPdf = names.letterPdf;
    item.status = 'pdf-ready';
    item.reasons = [];
    log(dir, `pdf #${item.id}: ${names.cvPdf} + ${names.letterPdf}`);
  }
  saveRun(dir, manifest, workOrder);
}

// ── readiness ─────────────────────────────────────────────────────────────────
function pendingTsvs() {
  if (!existsSync(ADDITIONS_DIR)) return [];
  return readdirSync(ADDITIONS_DIR).filter((f) => f.endsWith('.tsv'));
}

function loadRunWithOrder(runId) {
  const loaded = loadRun(runId);
  const workOrderPath = join(loaded.dir, 'work-order.json');
  if (!existsSync(workOrderPath)) fail('run triage first');
  return { ...loaded, workOrder: readJson(workOrderPath) };
}

function getItem(workOrder, id) {
  const item = workOrder.items.find((i) => i.id === Number(id));
  if (!item) fail(`item #${id} not found in work order`);
  return item;
}

function block(item, reason) {
  item.status = 'BLOCKED';
  if (!item.reasons.includes(reason)) item.reasons.push(reason);
}

async function cmdReadiness(o) {
  const { dir, manifest, workOrder } = loadRunWithOrder(o.run);
  if (manifest.dryRun) fail('readiness stages tracker rows — run without --dry-run');
  if (!existsSync(join(dir, 'preflight-sync.log'))) fail('run preflight first');

  const foreign = pendingTsvs().filter((f) => !f.startsWith(`workflow-${manifest.runId}-`));
  if (foreign.length) fail(`unrelated pending tracker TSVs exist: ${foreign.join(', ')} — merge them separately first`);

  const appsPath = join(ROOT, 'data', 'applications.md');
  const snapshotPath = join(dir, 'applications.before.md');
  const beforeApps = readFileSync(appsPath, 'utf8');
  if (!existsSync(snapshotPath)) writeFileSync(snapshotPath, beforeApps, 'utf8');

  const currentSync = await nodeScript('cv-sync-check.mjs');
  const syncNow = parseSyncCheck(currentSync.stdout + currentSync.stderr);
  const baselineSync = manifest.baseline.sync || { errors: [], warnings: [] };
  const syncOk = syncNow.errors.length <= baselineSync.errors.length
    && syncNow.warnings.length <= baselineSync.warnings.length;

  const candidates = workOrder.items.filter((i) => i.status === 'pdf-ready');
  const readiness = [];
  for (const item of candidates) {
    const reportText = existsSync(resolve(ROOT, item.report || ''))
      ? readFileSync(resolve(ROOT, item.report), 'utf8') : '';
    const letterText = existsSync(resolve(ROOT, item.letterMd || ''))
      ? readFileSync(resolve(ROOT, item.letterMd), 'utf8') : '';
    const facts = {
      reportExists: Boolean(reportText),
      score: parseScore(reportText),
      minScore: manifest.minScore,
      maxCvPages: manifest.maxCvPages ?? 2,
      expired: item.liveness === 'expired' || item.fit?.reason === 'expired-listing',
      fit: item.fit,
      clearanceRequired: item.clearance === 'required',
      proseApproved: hasProseApproval(letterText),
      styleTagged: /style_guide_version/i.test(letterText),
      cvPdf: pdfFacts(item.cvPdf || ''),
      letterPdf: pdfFacts(item.letterPdf || ''),
      distinctNames: Boolean(item.cvPdf && item.letterPdf && item.cvPdf !== item.letterPdf),
      syncClean: syncOk && manifest.baseline.poppler,
      // Start pessimistic: only a clean dry-run diff may flip this to true.
      verifyDeltaOk: false,
      stagedRow: false,
      mergeOk: false,
    };
    const verdict = evaluateReadiness(facts);
    readiness.push({ id: item.id, company: item.company, role: item.role, score: facts.score, ...verdict, facts });
  }

  // Stage one TSV per candidate that passed everything except tracker checks.
  // Facts start pessimistic: new-verify-errors is a placeholder until the dry
  // run completes, so it cannot be used to decide whether to stage a row.
  const mergeable = readiness.filter((r) => r.verdict === 'READY'
    || (r.reasons.length > 0 && r.reasons.every((x) => x === 'tracker-not-merged' || x === 'new-verify-errors')));
  let mergeCode = null;
  let verifyDelta = { ok: true, reason: 'no rows staged' };
  let unexpectedChanges = 0;

  if (mergeable.length) {
    const pendingIds = pendingTsvs().map((f) => Number((f.match(/-(\d+)\.tsv$/) || [])[1]) || 0);
    const maxId = Math.max(manifest.trackerMax || 0, ...parseTrackerRows(beforeApps).map((r) => r.num), ...pendingIds);
    const ids = allocateIds(maxId, mergeable.length);
    for (let i = 0; i < mergeable.length; i++) {
      const r = mergeable[i];
      const item = workOrder.items.find((x) => x.id === r.id);
      const row = buildTsvRow({
        id: ids[i], date: manifest.date, company: item.company, role: item.role,
        score: `${r.score}/5`, report: item.report, cvPdf: item.cvPdf,
        notes: `workflow ${manifest.runId}; source=${item.cvSource || 'explicit'}`,
      });
      const name = `workflow-${manifest.runId}-${item.id}.tsv`;
      writeFileSync(join(ADDITIONS_DIR, name), row + '\n', 'utf8');
      item.trackerId = ids[i];
      item.stagedTsv = name;
    }

    // 1) Dry-run the writers first. A parse/schema problem must be visible as
    //    a dirty verify delta BEFORE anything is written to the canonical tracker.
    for (const script of INTEGRITY) {
      if (script === 'verify-pipeline.mjs') continue; // read-only, no dry-run flag
      const result = await nodeScript(script, ['--dry-run']);
      if (result.code !== 0) {
        mergeCode = result.code;
        break;
      }
    }
    const dryVerify = await nodeScript('verify-pipeline.mjs');
    verifyDelta = diffVerify(manifest.baseline.verifyOutput || '', dryVerify.stdout + dryVerify.stderr);

    // 2) Commit only when the dry-run was clean. On a failed commit, restore
    //    the pre-run tracker from the snapshot instead of leaving a partial merge.
    if (mergeCode === null && !verifyDelta.ok) {
      mergeCode = 1; // dirty dry-run delta: block, do not write
      log(dir, 'readiness: dry-run verify delta dirty — refusing to write tracker');
    } else if (mergeCode === null) {
      for (const script of INTEGRITY) {
        const result = await nodeScript(script);
        if (result.code !== 0 && script !== 'verify-pipeline.mjs') {
          mergeCode = result.code;
          break;
        }
      }
      if (mergeCode !== null) {
        writeFileSync(appsPath, beforeApps, 'utf8');
        log(dir, 'readiness: integrity commit failed — restored applications.md from snapshot');
      } else {
        const finalVerify = await nodeScript('verify-pipeline.mjs');
        verifyDelta = diffVerify(manifest.baseline.verifyOutput || '', finalVerify.stdout + finalVerify.stderr);
      }
    }
    if (mergeCode === null) mergeCode = 0;
    const afterRows = parseTrackerRows(readFileSync(appsPath, 'utf8'));
    const beforeCount = parseTrackerRows(beforeApps).length;
    unexpectedChanges = Math.abs(afterRows.length - beforeCount - mergeable.length);
  }

  for (const r of readiness) {
    const item = workOrder.items.find((x) => x.id === r.id);
    const staged = !manifest.dryRun && mergeable.includes(r) && mergeCode === 0;
    const final = evaluateReadiness({
      ...r.facts,
      verifyDeltaOk: verifyDelta.ok,
      stagedRow: staged || Boolean(item.stagedTsv),
      mergeOk: mergeCode === 0 && verifyDelta.ok,
    });
    if (unexpectedChanges) {
      item.trackerNote = `tracker row count changed by ${unexpectedChanges} beyond staged rows (dedup/normalize)`;
      r.notes = [item.trackerNote];
    }
    item.verdict = final.verdict;
    item.reasons = final.reasons;
    if (final.verdict === 'BLOCKED') item.status = 'BLOCKED';
    r.verdict = final.verdict;
    r.reasons = final.reasons;
  }

  const report = {
    runId: manifest.runId,
    date: manifest.date,
    dryRun: manifest.dryRun,
    verifyDelta,
    unexpectedChanges,
    summary: {
      READY: readiness.filter((r) => r.verdict === 'READY').length,
      BLOCKED: readiness.filter((r) => r.verdict === 'BLOCKED').length,
    },
    items: readiness,
  };
  writeJsonAtomic(join(dir, 'readiness.json'), report);
  writeFileSync(join(dir, 'readiness.md'), renderReadinessMd(report), 'utf8');

  for (const item of workOrder.items.filter((i) => ['skipped', 'deferred', 'needs-review'].includes(i.status))) {
    item.verdict = item.status === 'skipped' ? 'SKIP' : 'BLOCKED';
  }
  manifest.counts.readiness = report.summary;
  setPhase(manifest, 'readiness', report.summary.BLOCKED ? 'blocked' : 'ok', JSON.stringify(report.summary));
  saveRun(dir, manifest, workOrder);
  log(dir, `readiness: ${JSON.stringify(report.summary)}`);
  console.log(readFileSync(join(dir, 'readiness.md'), 'utf8'));
  if (report.summary.BLOCKED) process.exitCode = 1;
}

function renderReadinessMd(report) {
  const lines = [
    `# Application readiness — ${report.runId} (${report.date})`,
    '',
    `READY: ${report.summary.READY} | BLOCKED: ${report.summary.BLOCKED}`,
    '',
    '| # | Company | Role | Score | Verdict | Reasons | Notes |',
    '|---|---------|------|-------|---------|---------|-------|',
  ];
  for (const item of report.items) {
    lines.push(`| ${item.id} | ${item.company || '—'} | ${item.role || '—'} | ${item.score ?? '—'} | ${item.verdict} | ${item.reasons.join(', ') || '—'} | ${(item.notes || []).join(', ') || '—'} |`);
  }
  lines.push('', `Verify baseline delta: ${report.verifyDelta.reason || 'n/a'}`, '');
  return lines.join('\n');
}

// ── finalize ──────────────────────────────────────────────────────────────────
async function cmdFinalize(o) {
  const { dir, manifest, workOrder } = loadRunWithOrder(o.run);
  const ready = workOrder.items.filter((i) => i.verdict === 'READY');
  if (!ready.length) {
    console.log('No READY items — nothing to finalize.');
    return;
  }
  const path = join(ROOT, 'data', 'pipeline.md');
  const readyRaw = new Set(ready.map((i) => i.raw).filter(Boolean));
  let lines = readFileSync(path, 'utf8').split('\n').filter((l) => !readyRaw.has(l));
  const processedLines = ready.map(finalizeLine);
  const heading = lines.findIndex((l) => /^##\s+(Processed|Procesados)\b/i.test(l));
  if (heading === -1) {
    lines.push('', '## Processed', ...processedLines);
  } else {
    let at = heading + 1;
    while (at < lines.length && lines[at].trim() !== '' && !/^##\s/.test(lines[at])) at += 1;
    lines.splice(at, 0, ...processedLines);
  }
  for (const item of ready) item.status = 'finalized';
  if (!manifest.dryRun) writeFileSync(path, lines.join('\n'), 'utf8');
  setPhase(manifest, 'finalize', 'ok', `finalized=${ready.length}${manifest.dryRun ? ' (dry-run)' : ''}`);
  saveRun(dir, manifest, workOrder);
  log(dir, `finalize: ${ready.length} pending URL(s) marked processed${manifest.dryRun ? ' (dry-run)' : ''}`);
}

// ── status ────────────────────────────────────────────────────────────────────
async function cmdStatus(o) {
  const { dir, manifest, workOrder } = loadRunWithOrder(o.run);
  console.log(`Run ${manifest.runId} — ${manifest.date} — dryRun=${manifest.dryRun}`);
  console.log('Phases:', Object.entries(manifest.phases).map(([k, v]) => `${k}:${v.status}`).join('  ') || 'none');
  console.log('\n| # | URL | Company | Role | Status | Verdict | Reasons |');
  console.log('|---|-----|---------|------|--------|---------|---------|');
  for (const item of workOrder.items) {
    console.log(`| ${item.id} | ${item.url} | ${item.company || '—'} | ${item.role || '—'} | ${item.status} | ${item.verdict || '—'} | ${(item.reasons || []).join(', ') || '—'} |`);
  }
  console.log(`\nState: ${dir}`);
}

// ── dispatch ──────────────────────────────────────────────────────────────────
async function main() {
  const argv = process.argv.slice(2);
  if (!argv.length || argv[0] === '--help' || argv[0] === '-h') { usage(); return; }
  const phase = argv[0];
  const o = opts(argv.slice(1));
  const commands = {
    init: cmdInit,
    preflight: cmdPreflight,
    scan: cmdScan,
    triage: cmdTriage,
    liveness: cmdLiveness,
    prescore: cmdPrescore,
    record: cmdRecord,
    pdf: cmdPdf,
    readiness: cmdReadiness,
    finalize: cmdFinalize,
    status: cmdStatus,
  };
  if (!commands[phase]) fail(`unknown phase: ${phase}`);
  await commands[phase](o);
}

main().catch((err) => fail(err.stack || err.message));
