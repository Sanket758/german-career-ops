/**
 * jobs.mjs — one serial background queue for browser work.
 *
 * Liveness checks and package generation both launch Chromium, and the
 * project rule is never to run Playwright in parallel. Jobs therefore run one
 * at a time, with progress and logs the dashboard polls through /api/jobs/:id.
 *
 * The last 50 job summaries are persisted to data/jobs.json so an agent can
 * still see a failed job after the API restarts. Running jobs from a previous
 * process are marked failed with a SERVER_RESTARTED hint.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DIR } from './paths.mjs';
import { logEvent, normalizeError } from './log.mjs';

const JOBS_FILE = process.env.DASHBOARD_JOBS_FILE || path.join(DIR.data, 'jobs.json');
const MAX_JOBS = 50;
const MAX_JOB_LOGS = 200;

const jobs = new Map();
let running = false;

function snapshot(job) {
  return {
    id: job.id,
    type: job.type,
    title: job.title,
    status: job.status,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    progress: { ...job.progress },
    cancelRequested: Boolean(job.cancelRequested),
    result: job.result,
    error: job.error,
    logs: job.logs.map((entry) => ({ ...entry })),
  };
}

function persist() {
  const payload = [...jobs.values()]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_JOBS)
    .map(snapshot);
  try {
    fs.mkdirSync(path.dirname(JOBS_FILE), { recursive: true });
    const temp = `${JOBS_FILE}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(payload, null, 2)}\n`);
    fs.renameSync(temp, JOBS_FILE);
  } catch (err) {
    console.error(`[dashboard] ERROR jobs.persist — ${err.message}`);
  }
}

function load() {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(JOBS_FILE, 'utf8'));
  } catch {
    return;
  }
  if (!Array.isArray(raw)) return;
  for (const item of raw.slice(0, MAX_JOBS)) {
    if (!item?.id || !item?.type) continue;
    const stale = item.status === 'queued' || item.status === 'running';
    jobs.set(item.id, {
      ...item,
      run: null,
      cancelRequested: false,
      status: stale ? 'failed' : item.status,
      finishedAt: stale ? new Date().toISOString() : item.finishedAt,
      progress: stale ? { ...item.progress, label: 'Interrupted' } : item.progress,
      error: stale
        ? {
            code: 'SERVER_RESTARTED',
            message: 'The API restarted while this job was running.',
            hint: 'Start the job again from the dashboard. Check GET /api/debug for the restart time.',
          }
        : item.error,
      logs: Array.isArray(item.logs) ? item.logs.slice(-MAX_JOB_LOGS) : [],
    });
  }
}
load();

function prune() {
  const sorted = [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const job of sorted.slice(MAX_JOBS)) jobs.delete(job.id);
}

function appendLog(job, level, message, extra = {}) {
  const entry = { ts: new Date().toISOString(), level, message, ...extra };
  job.logs.push(entry);
  if (job.logs.length > MAX_JOB_LOGS) job.logs.splice(0, job.logs.length - MAX_JOB_LOGS);
  logEvent(level, 'job.log', message, { jobId: job.id, type: job.type, ...extra });
}

/**
 * Queue a job. The runner receives a context with progress(), log(),
 * cancelled and requestId. Jobs never run in parallel.
 *
 * @param {{type: string, title: string, payload?: object, run: (ctx: object) => Promise<any>}} definition
 */
export function enqueueJob(definition) {
  const id = `job_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
  const total = Number(definition.payload?.total) || 0;
  const job = {
    id,
    type: definition.type,
    title: definition.title,
    status: 'queued',
    createdAt: new Date().toISOString(),
    startedAt: null,
    finishedAt: null,
    progress: { done: 0, total, label: 'Queued' },
    cancelRequested: false,
    result: null,
    error: null,
    logs: [],
    run: definition.run,
  };
  jobs.set(id, job);
  prune();
  persist();
  logEvent('info', 'job.queued', definition.title, {
    jobId: id,
    type: definition.type,
    total,
  });
  queueMicrotask(drain);
  return snapshot(job);
}

async function execute(job) {
  job.status = 'running';
  job.startedAt = new Date().toISOString();
  job.progress = { ...job.progress, label: 'Starting' };
  persist();
  logEvent('info', 'job.started', job.title, { jobId: job.id, type: job.type });

  const ctx = {
    requestId: job.id,
    get cancelled() {
      return Boolean(job.cancelRequested);
    },
    log(level, message, extra = {}) {
      appendLog(job, level, message, extra);
    },
    progress(done, total, label) {
      job.progress = { done, total: total || job.progress.total, label };
      persist();
      logEvent('debug', 'job.progress', label, {
        jobId: job.id,
        type: job.type,
        done,
        total: total || job.progress.total,
      });
    },
  };

  try {
    const result = await job.run(ctx);
    if (job.cancelRequested) {
      job.status = 'cancelled';
      job.result = result ?? null;
      job.progress = { ...job.progress, label: 'Cancelled' };
    } else {
      job.status = 'succeeded';
      job.result = result ?? null;
      job.progress = { ...job.progress, label: 'Done' };
    }
  } catch (err) {
    job.status = 'failed';
    job.error = normalizeError(err, {
      code: 'JOB_FAILED',
      hint:
        job.type === 'liveness'
          ? 'Run `npx playwright install chromium`, then retry. If the page requires sign-in, the result will be uncertain by design.'
          : 'Read the job logs for the failing generator output, then retry. GET /api/debug includes the same request id.',
    });
    appendLog(job, 'error', job.error.message, { code: job.error.code });
  } finally {
    job.finishedAt = new Date().toISOString();
    job.run = null;
    persist();
    logEvent(
      job.status === 'failed' ? 'error' : 'info',
      `job.${job.status}`,
      job.title,
      {
        jobId: job.id,
        type: job.type,
        durationMs: job.startedAt ? Date.now() - Date.parse(job.startedAt) : null,
        error: job.error?.message,
        hint: job.error?.hint,
      },
    );
  }
}

function drain() {
  if (running) return;
  const next = [...jobs.values()]
    .filter((job) => job.status === 'queued')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  if (!next) return;
  running = true;
  execute(next)
    .catch((err) => logEvent('error', 'job.runner', err.message, { jobId: next.id }))
    .finally(() => {
      running = false;
      queueMicrotask(drain);
    });
}

export function listJobs(limit = 20) {
  return [...jobs.values()]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit)
    .map(snapshot);
}

export function getJob(id) {
  const job = jobs.get(id);
  return job ? snapshot(job) : null;
}

export function cancelJob(id) {
  const job = jobs.get(id);
  if (!job) return null;
  if (job.status === 'queued') {
    job.status = 'cancelled';
    job.finishedAt = new Date().toISOString();
    job.progress = { ...job.progress, label: 'Cancelled' };
    persist();
    logEvent('info', 'job.cancelled', job.title, { jobId: job.id, type: job.type });
  } else if (job.status === 'running') {
    job.cancelRequested = true;
    job.progress = { ...job.progress, label: 'Cancelling after the current item' };
    persist();
    logEvent('warn', 'job.cancel_requested', job.title, { jobId: job.id, type: job.type });
  }
  return snapshot(job);
}

export { JOBS_FILE };
