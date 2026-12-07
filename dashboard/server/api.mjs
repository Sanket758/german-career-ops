#!/usr/bin/env node
/**
 * Career-Ops Dashboard API.
 *
 * Read endpoints are derived from the pipeline's own artefacts — evaluation
 * reports, the applications tracker, daily scan results, JD archives and the
 * output folder. Mutations only go through scripts/lib/tracker-store.mjs.
 *
 * Start with: node dashboard/server/api.mjs
 * Dev:        npm --prefix dashboard run dev:all
 */

import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { DIR, FILE, PROJECT_ROOT, relativeToProject } from './lib/paths.mjs';
import { buildPostings } from './lib/postings.mjs';
import {
  ownedOutputFile,
  setPostingNotes,
  setPostingStatus,
  setPostingsStatus,
} from './lib/mutations.mjs';
import { reveal } from './lib/reveal.mjs';
import { LOG_DIR, logEvent, newRequestId, normalizeError, readLogs, sendError } from './lib/log.mjs';
import { JOBS_FILE, cancelJob, enqueueJob, getJob, listJobs } from './lib/jobs.mjs';
import { LIVENESS_FILE, checkUrls, livenessSummary, readLiveness } from './lib/liveness.mjs';
import { generatePackage } from './lib/packages.mjs';
import { runWorkflow, validateWorkflowRequest } from './lib/workflow.mjs';
import { runScanJob } from './lib/scan-job.mjs';
import { readApplications, appendApplication, updateApplication } from '../../scripts/lib/tracker-store.mjs';
import { CANONICAL_STATUSES, normalizeStatus } from '../../scripts/lib/tracker-rules.mjs';

const app = express();

// ── Structured request logs + request ids ───────────────────────────────
// Every API response carries X-Request-Id. The same id appears in the log
// record and in error bodies, so an agent can move from a failed UI action to
// the exact log line without guessing.
app.use((req, res, next) => {
  req.requestId = newRequestId();
  res.setHeader('X-Request-Id', req.requestId);
  if (!req.originalUrl.startsWith('/api')) return next();
  const started = Date.now();
  res.on('finish', () => {
    const level =
      res.statusCode >= 500
        ? 'error'
        : res.statusCode >= 400
          ? 'warn'
          : req.method === 'GET'
            ? 'debug'
            : 'info';
    if (req.path === '/api/health' && res.statusCode === 200) return;
    logEvent(level, 'http.request', `${req.method} ${req.originalUrl.split('?')[0]} → ${res.statusCode}`, {
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Date.now() - started,
      origin: req.get('origin') || undefined,
    });
  });
  next();
});

// ── CORS allowlist + optional bearer token ──────────────────────────────
// Only the Vite dev server. Port 3001 belongs to unrelated local apps, so it
// must never be a trusted origin for this API's reads or writes.
const DEFAULT_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];
const ALLOWED_ORIGINS = new Set(
  (process.env.DASHBOARD_ALLOWED_ORIGINS || DEFAULT_ORIGINS.join(','))
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
);

function loadAuthToken() {
  const fromEnv = process.env.DASHBOARD_API_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  const tokenFile = process.env.DASHBOARD_TOKEN_FILE || path.join(PROJECT_ROOT, '.dashboard-token');
  try {
    return fs.readFileSync(tokenFile, 'utf8').trim() || null;
  } catch {
    return null;
  }
}
const AUTH_TOKEN = loadAuthToken();

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Dashboard-Token');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// CSRF guard: CORS stops a foreign page reading our responses, but it does not
// stop it firing a request at this API (a no-cors POST still runs the route).
// A write is therefore accepted only when it carries an allowlisted Origin or
// no browser provenance at all (curl, the CLI, the test runner).
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
app.use('/api', (req, res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = req.get('origin');
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return sendError(req, res, 403, 'CROSS_ORIGIN_BLOCKED', 'Cross-origin write blocked.', {
      hint: 'This API only accepts writes from its own page or a trusted origin in DASHBOARD_ALLOWED_ORIGINS.',
    });
  }
  // A browser that sends Origin is already judged by the allowlist above; the
  // Sec-Fetch-Site check covers the rare write that arrives without one.
  const site = req.get('sec-fetch-site');
  if (!origin && site && site !== 'same-origin' && site !== 'none') {
    return sendError(req, res, 403, 'CROSS_SITE_WRITE_BLOCKED', 'Cross-site write blocked.', {
      hint: 'Open the dashboard from its own URL; a script on another site cannot change tracker data.',
    });
  }
  next();
});

app.use(express.json({ limit: '1mb' }));

app.use('/api', (req, res, next) => {
  if (req.path === '/health') return next();
  if (!AUTH_TOKEN) return next();
  const authorization = String(req.get('authorization') || '');
  const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  const supplied = bearer || String(req.get('x-dashboard-token') || '');
  if (!safeEqual(supplied, AUTH_TOKEN)) {
    return res.status(401).json({ error: 'Unauthorized — dashboard API token required' });
  }
  next();
});

/** Serve a single approved file by basename (no traversal). */
function serveArtifact(req, res, directory) {
  const requested = String(req.params.name || '');
  const name = path.basename(requested);
  if (!name || name !== requested || name === '.' || name === '..') {
    return res.status(400).json({ error: 'Invalid filename' });
  }
  const fullPath = path.join(directory, name);
  try {
    if (!fs.statSync(fullPath).isFile()) throw new Error('not a file');
  } catch {
    return res.status(404).json({ error: 'File not found' });
  }
  return res.sendFile(fullPath);
}

function readTextSafe(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function parseTsv(file) {
  const text = readTextSafe(file);
  if (!text) return [];
  const lines = text.split('\n').filter((line) => line.trim());
  if (lines.length <= 1) return [];
  const headers = lines[0].split('\t').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cells = line.split('\t');
    return Object.fromEntries(headers.map((header, i) => [header, (cells[i] || '').trim()]));
  });
}

function current() {
  return buildPostings();
}

// ── Job helpers ─────────────────────────────────────────────────────────

const MAX_BULK_IDS = 50;
const MAX_LIVENESS_URLS = 40;
const MAX_PACKAGES = 10;

function parseIds(body) {
  const raw = Array.isArray(body?.ids) ? body.ids : [];
  const ids = [...new Set(raw.map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) {
    const err = new Error('No posting ids were supplied.');
    err.code = 'NO_IDS';
    err.hint = 'Send {"ids":["r001", ...]} or use a single-posting route.';
    throw err;
  }
  if (ids.length > MAX_BULK_IDS) {
    const err = new Error(`Too many postings in one request (${ids.length}); the limit is ${MAX_BULK_IDS}.`);
    err.code = 'TOO_MANY_IDS';
    err.hint = `Split the selection into batches of ${MAX_BULK_IDS} or fewer.`;
    throw err;
  }
  return ids;
}

function resolvePostings(ids) {
  const { postings, meta } = current();
  const wanted = new Set(ids);
  const selected = postings.filter((posting) => wanted.has(posting.id));
  const found = new Set(selected.map((posting) => posting.id));
  return { postings: selected, missing: ids.filter((id) => !found.has(id)), meta };
}

function summarizePosting(posting) {
  return {
    id: posting.id,
    company: posting.company,
    role: posting.role,
    url: posting.url || '',
  };
}

function enqueueLiveness(postings, requestId) {
  const urls = [...new Set(postings.map((posting) => posting.url).filter(Boolean))];
  if (!urls.length) {
    const err = new Error('None of the selected postings has a URL to check.');
    err.code = 'NO_URLS';
    err.hint = 'Add the posting URL to the report frontmatter or tracker row, then retry.';
    throw err;
  }
  if (urls.length > MAX_LIVENESS_URLS) {
    const err = new Error(`Liveness checks are limited to ${MAX_LIVENESS_URLS} URLs per job (${urls.length} selected).`);
    err.code = 'TOO_MANY_URLS';
    err.hint = `Select ${MAX_LIVENESS_URLS} or fewer postings. Running every URL at once is slow and makes false negatives harder to review.`;
    throw err;
  }
  const skipped = postings.length - urls.length;
  const job = enqueueJob({
    type: 'liveness',
    title: `Liveness check — ${urls.length} posting${urls.length === 1 ? '' : 's'}`,
    payload: { total: urls.length, requestId, postings: postings.map(summarizePosting) },
    run: (ctx) => checkUrls(urls, ctx),
  });
  return { job, skipped, urls: urls.length };
}

function enqueuePackages(postings, requestId) {
  if (postings.length > MAX_PACKAGES) {
    const err = new Error(`Package generation is limited to ${MAX_PACKAGES} postings per job (${postings.length} selected).`);
    err.code = 'TOO_MANY_PACKAGES';
    err.hint = `Select ${MAX_PACKAGES} or fewer; each package launches the CV and cover-letter renderers sequentially.`;
    throw err;
  }
  const job = enqueueJob({
    type: 'package',
    title: `Generate packages — ${postings.length} posting${postings.length === 1 ? '' : 's'}`,
    payload: { total: postings.length, requestId, postings: postings.map(summarizePosting) },
    run: async (ctx) => {
      const results = [];
      for (let index = 0; index < postings.length; index += 1) {
        if (ctx.cancelled) break;
        const posting = postings[index];
        ctx.progress(index, postings.length, `Packaging ${posting.company}`);
        try {
          const result = await generatePackage(posting, ctx);
          results.push({ ok: true, ...result });
        } catch (err) {
          const error = normalizeError(err, { code: 'PACKAGE_FAILED' });
          ctx.log('error', `${posting.company} — ${posting.role}: ${error.message}`, {
            code: error.code,
            hint: error.hint,
            details: error.details,
          });
          results.push({
            ok: false,
            id: posting.id,
            company: posting.company,
            role: posting.role,
            error,
          });
        }
        ctx.progress(index + 1, postings.length, `Packaged ${index + 1} of ${postings.length}`);
      }
      const generated = results.filter((row) => row.ok).length;
      const failed = results.filter((row) => !row.ok).length;
      if (generated === 0 && failed > 0) {
        const err = new Error(`All ${failed} package generation attempts failed.`);
        err.code = 'PACKAGES_FAILED';
        err.hint = 'Read the item errors in details.results. Fix the named gate, then retry one posting first.';
        err.details = { results };
        throw err;
      }
      return { requested: postings.length, generated, failed, results };
    },
  });
  return { job };
}

async function buildDebug(req) {
  let postings = [];
  let meta = null;
  let buildError = null;
  try {
    ({ postings, meta } = current());
  } catch (err) {
    buildError = normalizeError(err, { code: 'POSTINGS_BUILD_FAILED' });
  }

  const stat = (file) => {
    try {
      const value = fs.statSync(file);
      return { exists: true, size: value.size, modified: value.mtime.toISOString() };
    } catch {
      return { exists: false };
    }
  };

  const files = {
    tracker: { path: relativeToProject(FILE.applications), ...stat(FILE.applications) },
    profile: { path: relativeToProject(FILE.profile), ...stat(FILE.profile) },
    reports: { path: relativeToProject(DIR.reports), ...stat(DIR.reports) },
    output: { path: relativeToProject(DIR.output), ...stat(DIR.output) },
    jobDescriptions: { path: relativeToProject(DIR.jobDescriptions), ...stat(DIR.jobDescriptions) },
    dailyScans: { path: relativeToProject(DIR.dailyScans), ...stat(DIR.dailyScans) },
  };

  const hints = [];
  if (!files.tracker.exists) hints.push('data/applications.md is missing. Run `npm run doctor` before triaging.');
  if (!files.profile.exists) hints.push('config/profile.yml is missing. Copy config/profile.example.yml and fill it in.');
  if (!files.reports.exists) hints.push('reports/ is missing, so the queue will be empty. Run an evaluation first.');
  if (!files.output.exists) hints.push('output/ is missing. Package generation will create it.');
  if (buildError) hints.push('Building postings failed. The error is in this response; read `buildError.hint`.');
  if (!postings.length && !buildError) hints.push('No postings were built. Check reports/ and data/daily-scans/.');

  return {
    ok: !buildError,
    requestId: req?.requestId || null,
    generatedAt: new Date().toISOString(),
    app: {
      name: 'career-ops-dashboard',
      version: '0.2.0',
      node: process.version,
      uptimeSec: Math.round(process.uptime()),
      port: Number(process.env.API_PORT || 3100),
      auth: AUTH_TOKEN ? 'token required' : 'local only, no token',
      trackerOverride: Boolean(process.env.DASHBOARD_TRACKER_FILE),
    },
    paths: {
      projectRoot: PROJECT_ROOT,
      tracker: FILE.applications,
      jobsFile: JOBS_FILE,
      logsDir: LOG_DIR,
      livenessFile: LIVENESS_FILE,
    },
    files,
    counts: meta?.counts || null,
    latestScan: meta?.latestScan || null,
    liveness: livenessSummary(readLiveness()),
    jobs: listJobs(10),
    logs: readLogs({ limit: 50 }),
    hints,
    buildError,
    features: { bulkTriage: true, livenessJobs: true, packageJobs: true, structuredLogs: true },
  };
}

async function buildDebugBundle(req) {
  const debug = await buildDebug(req);
  const lines = [
    '# Career-Ops dashboard debug bundle',
    '',
    `Generated: ${debug.generatedAt}`,
    `Request id: ${debug.requestId || 'n/a'}`,
    '',
    '## Instructions for the agent',
    'Read this bundle top to bottom. Identify the failing request id or job id, quote the',
    'exact error code and hint, then inspect the named file. Do not guess at data that is',
    'not present here; ask for one additional log slice if needed.',
    '',
    '## Environment',
    '```json',
    JSON.stringify(debug.app, null, 2),
    '```',
    '',
    '## Data files',
    '```json',
    JSON.stringify(debug.files, null, 2),
    '```',
    '',
    '## Hints',
    ...(debug.hints.length ? debug.hints.map((hint) => `- ${hint}`) : ['- None.']),
    '',
    '## Recent jobs',
    '```json',
    JSON.stringify(debug.jobs, null, 2),
    '```',
    '',
    '## Recent logs (newest first, JSONL)',
    '```json',
    ...debug.logs.map((record) => JSON.stringify(record)),
    '```',
    '',
    debug.buildError ? `## Build error\n\`\`\`json\n${JSON.stringify(debug.buildError, null, 2)}\n\`\`\`` : '',
  ];
  return `${lines.join('\n')}\n`;
}

// ── Postings ────────────────────────────────────────────────────────────

app.get('/api/postings', (_req, res) => {
  try {
    const { postings, meta } = current();
    res.json({ postings, meta });
  } catch (err) {
    res.status(500).json({ error: `Could not build postings: ${err.message}` });
  }
});

app.get('/api/postings/:id', (req, res) => {
  const { postings, meta } = current();
  const posting = postings.find((item) => item.id === req.params.id);
  if (!posting) return res.status(404).json({ error: 'Posting not found' });
  res.json({ posting, meta });
});

app.get('/api/postings/:id/document', (req, res) => {
  const { postings } = current();
  const posting = postings.find((item) => item.id === req.params.id);
  if (!posting) return res.status(404).json({ error: 'Posting not found' });

  const type = req.query.type === 'jd' ? 'jd' : 'report';
  const relative = type === 'jd' ? posting.jdPath : posting.reportPath;
  if (!relative) return res.status(404).json({ error: `No ${type} file for this posting` });

  const absolute = path.resolve(PROJECT_ROOT, relative);
  const allowedRoot = type === 'jd' ? DIR.jobDescriptions : DIR.reports;
  if (!absolute.startsWith(allowedRoot + path.sep)) {
    return res.status(400).json({ error: 'Invalid document path' });
  }
  const markdown = readTextSafe(absolute);
  if (markdown === null) return res.status(404).json({ error: 'Document not found' });
  res.json({ type, path: relative, markdown });
});

app.post('/api/postings/bulk/status', (req, res) => {
  try {
    const ids = parseIds(req.body);
    const { status, reason } = req.body || {};
    if (!status) {
      return sendError(req, res, 400, 'STATUS_REQUIRED', 'status is required for a bulk update.', {
        hint: 'Send a canonical status: Applied, Responded, Interview, Offer, Rejected, Discarded, SKIP or Evaluated.',
      });
    }
    const { postings, missing } = resolvePostings(ids);
    if (!postings.length) {
      return sendError(req, res, 404, 'POSTINGS_NOT_FOUND', 'None of the selected posting ids exist.', {
        hint: 'Refresh the queue; the ids may be stale after a rescan.',
        details: { missing },
      });
    }
    const result = setPostingsStatus(postings, String(status), {
      reason: typeof reason === 'string' ? reason : '',
    });
    const refreshed = current();
    logEvent('info', 'triage.bulk', `Bulk ${status}: ${result.updated} updated, ${result.failed} failed.`, {
      requestId: req.requestId,
      status,
      updated: result.updated,
      failed: result.failed,
      missing,
    });
    res.json({
      success: result.failed === 0,
      ...result,
      missing,
      postings: refreshed.postings.filter((posting) => ids.includes(posting.id)),
      meta: refreshed.meta,
    });
  } catch (err) {
    const normalized = normalizeError(err, { code: 'BULK_STATUS_FAILED' });
    const canonicalHint = normalized.message.includes('canonical')
      ? `Use one of: ${CANONICAL_STATUSES.join(', ')}.`
      : normalized.hint;
    sendError(
      req,
      res,
      normalized.code === 'TOO_MANY_IDS' || normalized.code === 'INVALID_STATUS' ? 400 : 422,
      normalized.code,
      normalized.message,
      { hint: canonicalHint, details: normalized.details },
    );
  }
});

app.post('/api/postings/:id/status', (req, res) => {
  const { status, reason, notes } = req.body || {};
  if (!status) {
    return sendError(req, res, 400, 'STATUS_REQUIRED', 'status is required.', {
      hint: 'Send a canonical tracker status.',
    });
  }
  const { postings } = current();
  const posting = postings.find((item) => item.id === req.params.id);
  if (!posting) {
    return sendError(req, res, 404, 'POSTING_NOT_FOUND', 'Posting not found.', {
      hint: 'Refresh the queue; the posting id may be stale.',
    });
  }

  try {
    const result = setPostingStatus(posting, String(status), {
      reason: typeof reason === 'string' ? reason : '',
      notes: typeof notes === 'string' ? notes : undefined,
    });
    const refreshed = current();
    logEvent('info', 'triage.status', `${posting.company} → ${status}`, {
      requestId: req.requestId,
      postingId: posting.id,
      trackerId: result.id,
      status,
      created: result.created,
    });
    res.json({
      success: true,
      trackerId: result.id,
      created: result.created,
      posting: refreshed.postings.find((item) => item.id === posting.id) || posting,
      meta: refreshed.meta,
    });
  } catch (err) {
    const normalized = normalizeError(err, { code: 'STATUS_WRITE_FAILED' });
    sendError(
      req,
      res,
      422,
      normalized.code,
      normalized.message,
      {
        hint:
          normalized.code === 'INVALID_STATUS'
            ? `Use one of: ${CANONICAL_STATUSES.join(', ')}.`
            : 'The tracker write was rejected. Check that no other process holds the tracker lock, then retry.',
        details: normalized.details,
      },
    );
  }
});

app.post('/api/postings/:id/notes', (req, res) => {
  const notes = typeof req.body?.notes === 'string' ? req.body.notes : '';
  const { postings } = current();
  const posting = postings.find((item) => item.id === req.params.id);
  if (!posting) {
    return sendError(req, res, 404, 'POSTING_NOT_FOUND', 'Posting not found.', {
      hint: 'Refresh the queue; the posting id may be stale.',
    });
  }
  try {
    const result = setPostingNotes(posting, notes);
    logEvent('info', 'triage.notes', `Notes updated for ${posting.company}.`, {
      requestId: req.requestId,
      postingId: posting.id,
      trackerId: result.id,
      length: notes.length,
      created: result.created,
    });
    res.json({ success: true, trackerId: result.id, created: result.created });
  } catch (err) {
    const normalized = normalizeError(err, { code: 'NOTES_WRITE_FAILED' });
    sendError(req, res, 422, normalized.code, normalized.message, {
      hint: 'The tracker write was rejected. Check the file lock and retry.',
      details: normalized.details,
    });
  }
});

app.post('/api/postings/:id/reveal', async (req, res) => {
  const { postings } = current();
  const posting = postings.find((item) => item.id === req.params.id);
  if (!posting) return res.status(404).json({ error: 'Posting not found' });

  const target = String(req.body?.target || 'report');
  let absolute;
  if (target === 'output') absolute = DIR.output;
  else if (target === 'jd') absolute = posting.jdPath ? path.resolve(PROJECT_ROOT, posting.jdPath) : '';
  else if (target === 'file') absolute = ownedOutputFile(posting, req.body?.filename);
  else absolute = posting.reportPath ? path.resolve(PROJECT_ROOT, posting.reportPath) : '';

  if (!absolute) return res.status(404).json({ error: `Nothing to open for target "${target}"` });
  const result = await reveal(absolute);
  logEvent(result.ok ? 'info' : 'warn', 'posting.reveal', result.message, {
    requestId: req.requestId,
    postingId: posting.id,
    target,
    path: result.path,
  });
  res.json(result);
});

app.post('/api/postings/:id/liveness', (req, res) => {
  const { postings } = current();
  const posting = postings.find((item) => item.id === req.params.id);
  if (!posting) {
    return sendError(req, res, 404, 'POSTING_NOT_FOUND', 'Posting not found.', {
      hint: 'Refresh the queue and retry.',
    });
  }
  try {
    if (!posting.url) {
      return sendError(req, res, 400, 'NO_URL', 'This posting has no URL to check.', {
        hint: 'Add the posting URL to the report frontmatter or tracker row, then retry.',
      });
    }
    const { job } = enqueueLiveness([posting], req.requestId);
    logEvent('info', 'liveness.queued', `Liveness queued for ${posting.company}.`, {
      requestId: req.requestId,
      jobId: job.id,
      postingId: posting.id,
    });
    res.status(202).json({ job, message: 'Liveness check started.' });
  } catch (err) {
    const normalized = normalizeError(err, { code: 'LIVENESS_START_FAILED' });
    sendError(req, res, 400, normalized.code, normalized.message, {
      hint: normalized.hint,
      details: normalized.details,
    });
  }
});

app.post('/api/postings/:id/package', (req, res) => {
  const { postings } = current();
  const posting = postings.find((item) => item.id === req.params.id);
  if (!posting) {
    return sendError(req, res, 404, 'POSTING_NOT_FOUND', 'Posting not found.', {
      hint: 'Refresh the queue and retry.',
    });
  }
  try {
    const { job } = enqueuePackages([posting], req.requestId);
    logEvent('info', 'package.queued', `Package queued for ${posting.company}.`, {
      requestId: req.requestId,
      jobId: job.id,
      postingId: posting.id,
    });
    res.status(202).json({ job, message: 'Package generation started.' });
  } catch (err) {
    const normalized = normalizeError(err, { code: 'PACKAGE_START_FAILED' });
    sendError(req, res, 400, normalized.code, normalized.message, {
      hint: normalized.hint,
      details: normalized.details,
    });
  }
});

app.post('/api/liveness', (req, res) => {
  try {
    const ids = parseIds(req.body);
    const { postings } = resolvePostings(ids);
    if (!postings.length) {
      return sendError(req, res, 404, 'POSTINGS_NOT_FOUND', 'None of the selected postings exist.', {
        hint: 'Refresh the queue; the ids may be stale.',
      });
    }
    const { job, skipped, urls } = enqueueLiveness(postings, req.requestId);
    res.status(202).json({
      job,
      skipped,
      message: `Checking ${urls} posting${urls === 1 ? '' : 's'}${skipped ? `; ${skipped} without a URL were skipped` : ''}.`,
    });
  } catch (err) {
    const normalized = normalizeError(err, { code: 'LIVENESS_START_FAILED' });
    sendError(req, res, 400, normalized.code, normalized.message, {
      hint: normalized.hint,
      details: normalized.details,
    });
  }
});

app.post('/api/packages', (req, res) => {
  try {
    const ids = parseIds(req.body);
    const { postings } = resolvePostings(ids);
    if (!postings.length) {
      return sendError(req, res, 404, 'POSTINGS_NOT_FOUND', 'None of the selected postings exist.', {
        hint: 'Refresh the queue; the ids may be stale.',
      });
    }
    const { job } = enqueuePackages(postings, req.requestId);
    res.status(202).json({ job, message: `Generating ${postings.length} package${postings.length === 1 ? '' : 's'} in the background.` });
  } catch (err) {
    const normalized = normalizeError(err, { code: 'PACKAGE_START_FAILED' });
    sendError(req, res, 400, normalized.code, normalized.message, {
      hint: normalized.hint,
      details: normalized.details,
    });
  }
});

// ── Receipts for the standalone API consumers / older clients ───────────

app.get('/api/applications', (_req, res) => {
  res.json({ applications: readApplications(FILE.applications) });
});

app.post('/api/applications', (req, res) => {
  const { company, role, date, score, status, notes, job_url } = req.body || {};
  if (!company || !role) return res.status(400).json({ error: 'Company and role required' });
  const apps = readApplications(FILE.applications);
  const maxId = apps.reduce((max, app) => Math.max(max, parseInt(app.id, 10) || 0), 0);
  try {
    const id = appendApplication(FILE.applications, {
      id: maxId + 1,
      date: date || new Date().toISOString().slice(0, 10),
      company,
      role,
      score: score || 'N/A',
      status: normalizeStatus(status || 'Evaluated'),
      pdf: '❌',
      report: 'N/A',
      notes: notes || '',
      job_url: typeof job_url === 'string' ? job_url : '',
    });
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: `Failed to write tracker: ${err.message}` });
  }
});

app.put('/api/applications/:id', (req, res) => {
  const { status, notes, job_url } = req.body || {};
  if (!fs.existsSync(FILE.applications)) return res.status(404).json({ error: 'Tracker not found' });
  const changes = {};
  if (status !== undefined) changes.status = normalizeStatus(status);
  if (notes !== undefined) changes.notes = String(notes);
  if (job_url !== undefined) changes.job_url = String(job_url);
  if (!Object.keys(changes).length) return res.json({ success: true });
  try {
    const found = updateApplication(FILE.applications, req.params.id, changes);
    if (!found) return res.status(404).json({ error: `Application #${req.params.id} not found` });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: `Failed to write tracker: ${err.message}` });
  }
});

// ── Scans ───────────────────────────────────────────────────────────────

app.get('/api/scans', (_req, res) => {
  const { meta } = current();
  const history = parseTsv(FILE.scanHistory);
  const byStatus = {};
  for (const row of history) byStatus[row.status || 'unknown'] = (byStatus[row.status || 'unknown'] || 0) + 1;
  res.json({
    scans: meta.scans,
    latestScan: meta.latestScan,
    history: {
      total: history.length,
      byStatus,
      recent: history.slice(0, 40),
    },
  });
});

app.post('/api/scan', (req, res) => {
  const active = listJobs(50).some(
    (job) => job.type === 'scan' && (job.status === 'queued' || job.status === 'running'),
  );
  if (active) {
    return sendError(req, res, 409, 'SCAN_ALREADY_RUNNING', 'A portal scan is already queued or running.', {
      hint: 'Follow the current job in the monitor; scans run one at a time.',
    });
  }
  const job = enqueueJob({
    type: 'scan',
    title: 'Portal scan',
    payload: { total: 1, requestId: req.requestId },
    run: (ctx) => runScanJob(ctx, req.requestId),
  });
  logEvent('info', 'scan.queued', 'Portal scan queued.', {
    requestId: req.requestId,
    jobId: job.id,
  });
  res.json({ status: 'started', message: 'Scan started. New roles will appear after it finishes.', job });
});

app.post('/api/workflow', (req, res) => {
  try {
    const request = validateWorkflowRequest(req.body);
    const active = listJobs(50).some(
      (job) => job.type === 'workflow' && (job.status === 'queued' || job.status === 'running'),
    );
    if (active) {
      return sendError(req, res, 409, 'WORKFLOW_ALREADY_RUNNING', 'A workflow phase is already queued or running.', {
        hint: 'Follow the current job in the monitor; phases run one at a time so they cannot interleave their writes.',
      });
    }
    const job = enqueueJob({
      type: 'workflow',
      title: `Workflow — ${request.phase}${request.runId ? ` (${request.runId})` : ''}`,
      payload: {
        total: 1,
        requestId: req.requestId,
        phase: request.phase,
        runId: request.runId,
        dryRun: request.dryRun,
      },
      run: (ctx) => runWorkflow(request, ctx),
    });
    logEvent('info', 'workflow.queued', `Workflow ${request.phase} queued.`, {
      requestId: req.requestId,
      jobId: job.id,
      phase: request.phase,
      runId: request.runId,
      dryRun: request.dryRun,
    });
    res.json({ job, message: `Workflow ${request.phase} queued. Follow it in the job monitor.` });
  } catch (err) {
    sendError(req, res, 400, err.code || 'WORKFLOW_INVALID', err.message, { hint: err.hint });
  }
});

// ── Jobs, logs and agent diagnostics ────────────────────────────────────

app.get('/api/jobs', (req, res) => {
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  res.json({ jobs: listJobs(limit) });
});

app.get('/api/jobs/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) {
    return sendError(req, res, 404, 'JOB_NOT_FOUND', 'Job not found.', {
      hint: 'List recent jobs with GET /api/jobs; ids are not reused across restarts.',
    });
  }
  res.json({ job });
});

app.post('/api/jobs/:id/cancel', (req, res) => {
  const job = cancelJob(req.params.id);
  if (!job) {
    return sendError(req, res, 404, 'JOB_NOT_FOUND', 'Job not found.', {
      hint: 'List recent jobs with GET /api/jobs.',
    });
  }
  logEvent('info', 'job.cancel_api', `Cancel requested for ${job.id}.`, {
    requestId: req.requestId,
    jobId: job.id,
    status: job.status,
  });
  res.json({ job });
});

app.get('/api/logs', (req, res) => {
  res.json({
    logs: readLogs({
      limit: req.query.limit,
      level: req.query.level ? String(req.query.level) : undefined,
      event: req.query.event ? String(req.query.event) : undefined,
      since: req.query.since ? String(req.query.since) : undefined,
    }),
    filters: {
      limit: Number(req.query.limit) || 60,
      level: req.query.level || null,
      event: req.query.event || null,
      since: req.query.since || null,
    },
  });
});

app.get('/api/debug', async (req, res) => {
  try {
    res.json(await buildDebug(req));
  } catch (err) {
    const normalized = normalizeError(err, { code: 'DEBUG_FAILED' });
    sendError(req, res, 500, normalized.code, normalized.message, {
      hint: 'Read the API terminal. The debug endpoint itself failed, so no file diagnostics are available.',
      details: normalized.details,
    });
  }
});

app.get('/api/debug/bundle', async (req, res) => {
  try {
    const bundle = await buildDebugBundle(req);
    if (req.query.download) {
      res.setHeader('Content-Disposition', 'attachment; filename="career-ops-dashboard-debug.md"');
    }
    res.type('text/markdown').send(bundle);
  } catch (err) {
    const normalized = normalizeError(err, { code: 'DEBUG_BUNDLE_FAILED' });
    sendError(req, res, 500, normalized.code, normalized.message, {
      hint: 'Read the API terminal; the bundle could not be assembled.',
    });
  }
});

// ── Profile, session, files ─────────────────────────────────────────────

app.get('/api/profile', (_req, res) => {
  const text = readTextSafe(FILE.profile);
  if (!text) return res.status(404).json({ error: 'Profile not found' });
  try {
    res.json(yaml.load(text) || {});
  } catch (err) {
    res.status(500).json({ error: `profile.yml is not valid YAML: ${err.message}` });
  }
});

app.get('/api/session', (_req, res) => {
  const text = readTextSafe(FILE.session);
  if (!text) return res.json({ initialized: false });
  try {
    res.json(JSON.parse(text));
  } catch (err) {
    res.status(500).json({ error: `Malformed session-state.json: ${err.message}` });
  }
});

app.get('/api/output-files', (_req, res) => {
  if (!fs.existsSync(DIR.output)) return res.json({ files: [] });
  const files = fs
    .readdirSync(DIR.output)
    .filter((name) => /\.(pdf|html|md|txt)$/i.test(name))
    .map((name) => {
      const full = path.join(DIR.output, name);
      try {
        const stat = fs.statSync(full);
        return {
          filename: name,
          path: relativeToProject(full),
          modified: stat.mtime.toISOString(),
          size: stat.size,
          url: `/api/output-files/${encodeURIComponent(name)}`,
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.modified.localeCompare(a.modified));
  res.json({ files });
});

app.get('/api/output-files/:name', (req, res) => serveArtifact(req, res, DIR.output));
app.get('/api/reports/:name', (req, res) => serveArtifact(req, res, DIR.reports));

// ── Health ──────────────────────────────────────────────────────────────

app.get('/api/health', (_req, res) => {
  let counts = null;
  try {
    const { postings } = current();
    counts = { postings: postings.length };
  } catch {
    counts = null;
  }
  res.json({
    status: 'ok',
    project_root: PROJECT_ROOT,
    counts,
    files_present: {
      applications: fs.existsSync(FILE.applications),
      reports: fs.existsSync(DIR.reports),
      jobDescriptions: fs.existsSync(DIR.jobDescriptions),
      dailyScans: fs.existsSync(DIR.dailyScans),
      profile: fs.existsSync(FILE.profile),
      output: fs.existsSync(DIR.output),
    },
  });
});

// ── Built SPA (after API routes) ────────────────────────────────────────

const distDir = path.join(PROJECT_ROOT, 'dashboard', 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir));
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

// Express's default handler answers with an HTML stack trace outside
// production; agents and the UI both expect the JSON error shape.
app.use((err, req, res, _next) => {
  const status = Number(err?.status || err?.statusCode) || 500;
  const normalized = normalizeError(err, { code: 'UNHANDLED_ERROR' });
  logEvent('error', 'api.unhandled', normalized.message, {
    requestId: req.requestId,
    path: req.originalUrl?.split('?')[0],
    code: normalized.code,
    details: normalized.details,
  });
  if (res.headersSent) return res.end();
  return res.status(status).json({
    error: status >= 500 ? 'The dashboard hit an unexpected error.' : normalized.message,
    code: normalized.code,
    hint: 'Read GET /api/debug for the request id, recent logs and file checks.',
    requestId: req.requestId || null,
  });
});

const PORT = process.env.API_PORT || 3100;
app.listen(PORT, '127.0.0.1', () => {
  console.log(`\nCareer-Ops dashboard → http://127.0.0.1:${PORT}`);
  console.log(`  project root: ${PROJECT_ROOT}`);
  console.log(`  auth: ${AUTH_TOKEN ? 'token required' : 'local only, no token'}`);
  console.log('');
});
