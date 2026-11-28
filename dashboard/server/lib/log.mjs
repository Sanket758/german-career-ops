/**
 * log.mjs — structured logs for humans and agents.
 *
 * Every API request, job transition and failure lands in
 * data/logs/dashboard-YYYY-MM-DD.jsonl as one JSON object per line, and on
 * stderr in a short readable form. Fields whose names look secret are redacted
 * before they leave the process.
 *
 * Agents should read GET /api/debug or GET /api/debug/bundle rather than
 * scraping terminal output: those responses carry the same records plus the
 * request ids needed to correlate a UI error with a log line.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DIR } from './paths.mjs';

export const LOG_DIR = process.env.DASHBOARD_LOG_DIR || path.join(DIR.data, 'logs');
const SECRET_KEY = /(token|secret|password|passwd|authorization|api[_-]?key|cookie|session)/i;
const MAX_DEPTH = 4;
const MAX_STRING = 4000;

export function newRequestId(prefix = 'req') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function scrub(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}… [truncated]` : value;
  }
  if (typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[depth limit]';
  if (seen.has(value)) return '[circular]';
  seen.add(value);

  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      code: value.code,
      stack: String(value.stack || '').split('\n').slice(0, 6).join('\n'),
    };
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => scrub(item, depth + 1, seen));

  const out = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = SECRET_KEY.test(key) ? '[redacted]' : scrub(item, depth + 1, seen);
  }
  return out;
}

/** Redact and truncate any object that is about to be logged or returned. */
export function redact(value) {
  return scrub(value);
}

function logFileFor(date = new Date()) {
  return path.join(LOG_DIR, `dashboard-${date.toISOString().slice(0, 10)}.jsonl`);
}

/**
 * Write one structured log record.
 * @param {'debug'|'info'|'warn'|'error'} level
 * @param {string} event stable dot-separated event name, e.g. job.failed
 * @param {string} message one sentence a human can act on
 * @param {object} [fields] safe context; secrets are redacted
 */
export function logEvent(level, event, message, fields = {}) {
  const record = {
    ts: new Date().toISOString(),
    level,
    event,
    message,
    ...redact(fields),
  };

  const suffix = record.requestId ? ` request=${record.requestId}` : record.jobId ? ` job=${record.jobId}` : '';
  const line = `[dashboard] ${level.toUpperCase()} ${event}${suffix} — ${message}`;
  // Debug records stay in the JSONL file; printing every successful request
  // would drown the warnings an operator actually needs in the terminal.
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else if (level !== 'debug') console.log(line);

  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.appendFileSync(logFileFor(new Date(record.ts)), `${JSON.stringify(record)}\n`);
  } catch (err) {
    console.error(`[dashboard] ERROR log.write — ${err.message}`);
  }
  return record;
}

/**
 * Tail the most recent log records, newest first.
 * @param {{limit?: number, level?: string, event?: string, since?: string}} [options]
 */
export function readLogs(options = {}) {
  const limit = Math.min(500, Math.max(1, Number(options.limit) || 60));
  const files = [];
  if (fs.existsSync(LOG_DIR)) {
    for (const name of fs.readdirSync(LOG_DIR)) {
      if (/^dashboard-\d{4}-\d{2}-\d{2}\.jsonl$/.test(name)) files.push(name);
    }
  }
  files.sort().reverse();

  const out = [];
  for (const name of files) {
    let text;
    try {
      text = fs.readFileSync(path.join(LOG_DIR, name), 'utf8');
    } catch {
      continue;
    }
    const lines = text.split('\n').filter(Boolean);
    for (let i = lines.length - 1; i >= 0 && out.length < limit; i -= 1) {
      let record;
      try {
        record = JSON.parse(lines[i]);
      } catch {
        continue;
      }
      if (options.level && record.level !== options.level) continue;
      if (options.event && !String(record.event || '').includes(options.event)) continue;
      if (options.since && record.ts < options.since) continue;
      out.push(record);
    }
    if (out.length >= limit) break;
  }
  return out;
}

/** A compact error object attached to API responses and job failures. */
export function normalizeError(err, fallback = {}) {
  const raw = err instanceof Error ? err : new Error(String(err || 'Unknown error'));
  return {
    code: raw.code || fallback.code || 'INTERNAL_ERROR',
    message: raw.message || fallback.message || 'Something went wrong',
    hint:
      raw.hint ||
      fallback.hint ||
      'Open GET /api/debug for the request id, recent logs and data-file checks.',
    details: raw.details || fallback.details || undefined,
    stack: String(raw.stack || '').split('\n').slice(0, 8).join('\n'),
  };
}

/** Build an Error with an agent-actionable hint. */
export function agentError(message, { code = 'AGENT_ACTION_REQUIRED', hint, details, cause } = {}) {
  const err = new Error(message);
  err.code = code;
  err.hint = hint;
  err.details = details;
  if (cause) err.cause = cause;
  return err;
}

/** Send a consistent error body and log it. */
export function sendError(req, res, status, code, message, options = {}) {
  const requestId = req.requestId || newRequestId();
  const record = logEvent(status >= 500 ? 'error' : 'warn', 'api.error', message, {
    requestId,
    code,
    method: req.method,
    path: req.originalUrl?.split('?')[0],
    hint: options.hint,
    details: options.details,
  });
  res.status(status).json({
    error: message,
    code,
    hint: options.hint || 'Call GET /api/debug for logs and file checks. Mention this request id.',
    details: options.details,
    requestId: record.requestId || requestId,
  });
}
