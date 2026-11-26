#!/usr/bin/env node
/**
 * tracker-store.mjs — the one reader/writer for data/applications.md.
 *
 * The tracker is a hand-edited markdown table, so cells must keep their
 * fixed column positions: a naive `.split('|').filter(Boolean)` shifts every
 * column after the first empty cell and silently destroys rows. This module
 * provides:
 *
 *   - parseApplications(text)   pure parser (public fields only)
 *   - serializeRow(row)         writes an escaped markdown row
 *   - readApplications(file)    convenience reader
 *   - appendApplication(file,row) / updateApplication(file,id,changes)
 *                               locked, atomic writers
 *   - withTrackerLock(file,fn)  advisory single-writer lockfile
 *
 * No third-party imports, no network access: the file is copied verbatim into
 * the E2E sandbox so the server under test uses exactly this implementation.
 */

import fs from 'node:fs';

const LOCK_STALE_MS = 30_000;
const LOCK_TIMEOUT_MS = 5_000;
const MAX_CELLS = 10;

/**
 * Escape a single markdown-table cell: pipes and newlines must never break the
 * surrounding table.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeCell(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, '\\n');
}

/**
 * Undo escapeCell for newline escapes (escaped pipes are handled by the
 * splitCells scanner so column boundaries stay unambiguous).
 * @param {string} value
 * @returns {string}
 */
export function unescapeCell(value) {
  return String(value ?? '').replace(/\\n/g, '\n');
}

/**
 * Split a table row on UNESCAPED pipes, preserving empty cells. Leading and
 * trailing alignment pipes are discarded; interior empties are kept.
 * @param {string} line
 * @returns {string[]}
 */
export function splitCells(line) {
  let body = String(line ?? '').trim();
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);

  const cells = [];
  let current = '';
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === '\\' && body[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(unescapeCell(current).trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(unescapeCell(current).trim());
  return cells;
}

function isHeaderLine(cells) {
  return cells.length > 0 && cells[0] === '#';
}

function isSeparatorLine(cells) {
  return (
    cells.length > 0 &&
    cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s/g, '')))
  );
}

/** @param {string[]} cells */
function rowFromCells(cells) {
  const [id = '', date = '', company = '', role = '', score = '', status = '', pdf = '', report = '', notes = '', jobUrl = ''] = cells;
  return {
    id,
    date,
    company,
    role,
    score,
    status,
    pdf,
    report,
    notes,
    // Older rows keep their URL inside notes; newer rows carry a dedicated,
    // unwrapped job_url column. Both are supported on read.
    job_url: jobUrl || extractFirstUrl(`${notes} ${jobUrl}`),
  };
}

function extractFirstUrl(text) {
  const match = String(text ?? '').match(/https?:\/\/[^\s|)]+/);
  return match ? match[0] : '';
}

/**
 * Parse every data row in a tracker document. Only the exact header (`# …`)
 * and separator (`|---|…|`) lines are skipped — a row containing the words
 * "Company" or "---" in a note is a legitimate row and must survive.
 *
 * @param {string} text whole applications.md content
 * @param {{withMeta?: boolean}} [options]
 * @returns {Array<object>}
 */
export function parseApplications(text, options = {}) {
  return parseDocument(text, options).rows;
}

/**
 * Parse with line numbers and raw lines attached (for in-place updates).
 * Internal fields are prefixed with `__` and never returned by parseApplications.
 * @param {string} text
 * @returns {Array<object>}
 */
export function parseApplicationsWithMeta(text) {
  return parseDocument(text, { withMeta: true }).rows;
}

function parseDocument(text, { withMeta = false } = {}) {
  const lines = String(text ?? '').split('\n');
  const rows = [];
  let insertIndex = lines.length;
  let sawTable = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trimStart().startsWith('|')) continue;

    const cells = splitCells(line);
    if (isHeaderLine(cells)) continue;
    if (isSeparatorLine(cells)) {
      sawTable = true;
      insertIndex = i + 1;
      continue;
    }

    // A data row needs at least an id and a status column.
    if (cells.length < 6 || !/^\d+$/.test(cells[0])) continue;

    const row = rowFromCells(cells);
    if (withMeta) {
      row.__line = i;
      row.__raw = line;
      row.__cells = cells;
    }
    rows.push(row);
  }

  // No table at all: append at the end of the document.
  if (!sawTable) insertIndex = lines.length;

  return { lines, rows, insertIndex };
}

/**
 * Serialise one application row. Include `job_url` as a 10th column whenever
 * the caller supplies it (including an empty string), so new rows persist the
 * URL as real data rather than folding it into notes.
 * @param {object} row
 * @returns {string}
 */
export function serializeRow(row) {
  const cells = [
    row.id ?? '',
    row.date ?? '',
    row.company ?? '',
    row.role ?? '',
    row.score ?? '',
    row.status ?? '',
    row.pdf ?? '',
    row.report ?? '',
    row.notes ?? '',
  ];
  if (row.job_url !== undefined && row.job_url !== null && row.job_url !== '') {
    cells.push(row.job_url);
  } else if (Object.prototype.hasOwnProperty.call(row, 'job_url')) {
    cells.push('');
  }
  return `| ${cells.slice(0, MAX_CELLS).map(escapeCell).join(' | ')} |`;
}

/** @param {Array<object>} rows @returns {number} */
export function nextId(rows) {
  return rows.reduce((max, row) => {
    const parsed = parseInt(row.id, 10);
    return Number.isNaN(parsed) ? max : Math.max(max, parsed);
  }, 0) + 1;
}

function loadDocument(filePath) {
  if (!fs.existsSync(filePath)) {
    return { lines: [], rows: [], insertIndex: 0, text: '' };
  }
  const text = fs.readFileSync(filePath, 'utf8');
  const doc = parseDocument(text, { withMeta: true });
  return { ...doc, text };
}

function sleepSync(ms) {
  const buffer = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(buffer, 0, 0, ms);
}

/**
 * Run `fn` while holding an advisory lockfile next to the tracker. Writes from
 * the dashboard, CLI and Gmail bridge all funnel through here, so concurrent
 * processes cannot interleave read-modify-write cycles.
 *
 * @template T
 * @param {string} filePath path to applications.md
 * @param {() => T} fn critical section (performs the write itself)
 * @returns {T}
 */
export function withTrackerLock(filePath, fn) {
  const lockFile = `${filePath}.lock`;
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  let fd;

  for (;;) {
    try {
      fd = fs.openSync(lockFile, 'wx');
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      try {
        if (Date.now() - fs.statSync(lockFile).mtimeMs > LOCK_STALE_MS) {
          fs.unlinkSync(lockFile);
        }
      } catch {
        // Lock vanished between stat and unlink — retry.
      }
      if (Date.now() >= deadline) {
        throw new Error(`Timed out acquiring tracker lock ${lockFile}`);
      }
      sleepSync(25);
    }
  }

  try {
    fs.writeSync(fd, String(process.pid));
    return fn();
  } finally {
    fs.closeSync(fd);
    try {
      fs.unlinkSync(lockFile);
    } catch {
      // Best effort — the stale-lock check above covers a crash between write
      // and unlink.
    }
  }
}

/**
 * Read all applications from disk.
 * @param {string} filePath
 * @returns {Array<object>}
 */
export function readApplications(filePath) {
  if (!fs.existsSync(filePath)) return [];
  return parseApplications(fs.readFileSync(filePath, 'utf8'));
}

/**
 * Append a row under the advisory lock. Returns the id written.
 * @param {string} filePath
 * @param {object} row
 * @returns {string|number}
 */
export function appendApplication(filePath, row) {
  return withTrackerLock(filePath, () => {
    const doc = loadDocument(filePath);
    const id = row.id ?? nextId(doc.rows);
    const newRow = serializeRow({ ...row, id });

    const lines = [...doc.lines];
    // Append after the last data row (matches the old dashboard POST behaviour)
    // rather than at the top of the table.
    const appendIndex = doc.rows.length
      ? Math.max(...doc.rows.map((row) => row.__line)) + 1
      : doc.insertIndex;
    lines.splice(appendIndex, 0, newRow);
    fs.writeFileSync(filePath, lines.join('\n'));
    return id;
  });
}

/**
 * Update an existing row by id under the advisory lock.
 * Only the supplied fields change; all other cells (including empty ones)
 * keep their positions.
 *
 * @param {string} filePath
 * @param {string|number} id
 * @param {object} changes
 * @returns {boolean} true when the row was found and written
 */
export function updateApplication(filePath, id, changes) {
  return withTrackerLock(filePath, () => {
    const doc = loadDocument(filePath);
    const target = doc.rows.find((row) => row.id === String(id));
    if (!target) return false;

    const updated = { ...target, ...changes };
    delete updated.__line;
    delete updated.__raw;
    delete updated.__cells;

    const lines = [...doc.lines];
    lines[target.__line] = serializeRow(updated);
    fs.writeFileSync(filePath, lines.join('\n'));
    return true;
  });
}
