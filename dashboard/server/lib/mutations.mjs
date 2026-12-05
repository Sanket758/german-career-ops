/**
 * mutations.mjs — the only writer in the dashboard.
 *
 * `applications.md` is never edited by hand here: all writes go through
 * scripts/lib/tracker-store.mjs, which owns the markdown table contract and
 * the single-writer lock used by the CLI, Gmail bridge and merge scripts.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DIR, FILE } from './paths.mjs';
import { invalidatePostings } from './postings.mjs';
import {
  appendApplication,
  readApplications,
  updateApplication,
} from '../../../scripts/lib/tracker-store.mjs';
import {
  CANONICAL_STATUSES,
  normalizeCompany,
  normalizeStatus,
  roleMatches,
} from '../../../scripts/lib/tracker-rules.mjs';

const SENT_STATUSES = new Set(['Applied', 'Responded', 'Interview', 'Offer', 'Rejected']);

function normalizeUrl(value) {
  return String(value ?? '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
}

function findRow(posting, rows) {
  if (posting.trackerId) {
    const byId = rows.find((row) => row.id === String(posting.trackerId));
    if (byId) return byId;
  }
  if (posting.url) {
    const url = normalizeUrl(posting.url);
    const byUrl = rows.find((row) => normalizeUrl(row.job_url) === url);
    if (byUrl) return byUrl;
  }
  // A scan posting is identified by its URL alone. The company + role
  // fallback below matches two different jobs at the same company — Clera's
  // "Software Engineer, Foundation" and "Software Engineer, Voice AI /
  // Backend" overlap on "software" and "engineer" — and writing into that
  // neighbour's row destroys the real job's status. A scan posting whose URL
  // matches no row is a new job and must get its own row.
  if (posting.origin === 'scan') return null;
  if (posting.reportFile) {
    const byFile = rows.find((row) => String(row.report || '').includes(posting.reportFile));
    if (byFile) return byFile;
  }
  const companyKey = normalizeCompany(posting.company);
  return (
    rows.find(
      (row) =>
        normalizeCompany(row.company) === companyKey && roleMatches(row.role, posting.role),
    ) || null
  );
}

function appendReason(notes, reason, date) {
  if (!reason) return notes;
  const stamp = `[${date}] ${reason}`;
  return notes.includes(reason) ? notes : [notes, stamp].filter(Boolean).join(' · ');
}

function pdfCell(posting) {
  const cv = (posting.packageFiles || []).find((file) => /\.pdf$/i.test(file.filename));
  return cv ? `output/${cv.filename}` : '❌';
}

function reportCell(posting) {
  if (!posting.reportFile) return '❌';
  const label = String(posting.reportNumber ?? '').padStart(3, '0');
  return `[${label}](reports/${posting.reportFile})`;
}

function defaultNotes(posting, status, date) {
  if (SENT_STATUSES.has(status)) return `Applied via dashboard ${date}`;
  if (status === 'Discarded') return `No longer available (dashboard ${date})`;
  if (status === 'SKIP') return `Not relevant (dashboard ${date})`;
  return '';
}

/**
 * Set a posting's canonical tracker status, creating its tracker row on the
 * first write. Returns the tracker row id.
 *
 * @param {object} posting
 * @param {string} rawStatus
 * @param {{reason?: string, notes?: string}} [options]
 */
export function setPostingStatus(posting, rawStatus, options = {}) {
  if (!posting) throw new Error('Posting not found');
  if (!CANONICAL_STATUSES.includes(rawStatus)) {
    const err = new Error(`Status "${rawStatus}" is not canonical`);
    err.code = 'INVALID_STATUS';
    throw err;
  }
  const date = new Date().toISOString().slice(0, 10);
  const rows = readApplications(FILE.applications);
  const existing = findRow(posting, rows);

  const reason = typeof options.reason === 'string' ? options.reason.trim() : '';
  let notes =
    typeof options.notes === 'string' ? options.notes.trim() : (existing?.notes ?? '');
  notes = appendReason(notes, reason, date);
  if (!notes) notes = defaultNotes(posting, rawStatus, date);

  if (existing) {
    updateApplication(FILE.applications, existing.id, { status: rawStatus, notes });
    invalidatePostings();
    return { id: existing.id, created: false };
  }

  const id = appendApplication(FILE.applications, {
    date,
    company: posting.company,
    role: posting.role,
    score: typeof posting.score === 'number' ? `${posting.score.toFixed(1)}/5` : 'N/A',
    status: rawStatus,
    pdf: pdfCell(posting),
    report: reportCell(posting),
    notes,
    job_url: posting.url || '',
  });
  invalidatePostings();
  return { id, created: true };
}

/**
 * Replace the notes on a posting's tracker row.
 * @param {object} posting
 * @param {string} notes
 */
export function setPostingNotes(posting, notes) {
  if (!posting) throw new Error('Posting not found');
  const rows = readApplications(FILE.applications);
  const existing = findRow(posting, rows);
  if (existing) {
    updateApplication(FILE.applications, existing.id, { notes: String(notes ?? '') });
    invalidatePostings();
    return { id: existing.id, created: false };
  }

  const id = appendApplication(FILE.applications, {
    date: new Date().toISOString().slice(0, 10),
    company: posting.company,
    role: posting.role,
    score: typeof posting.score === 'number' ? `${posting.score.toFixed(1)}/5` : 'N/A',
    status: normalizeStatus('Evaluated'),
    pdf: pdfCell(posting),
    report: reportCell(posting),
    notes: String(notes ?? ''),
    job_url: posting.url || '',
  });
  invalidatePostings();
  return { id, created: true };
}

/**
 * Apply one canonical status to many postings.
 * Each item is independent: one missing/locked row does not abort the batch.
 *
 * @param {object[]} postings
 * @param {string} rawStatus
 * @param {{reason?: string}} [options]
 */
export function setPostingsStatus(postings, rawStatus, options = {}) {
  if (!CANONICAL_STATUSES.includes(rawStatus)) {
    const err = new Error(`Status "${rawStatus}" is not canonical`);
    err.code = 'INVALID_STATUS';
    throw err;
  }
  const results = [];
  for (const posting of postings) {
    try {
      const result = setPostingStatus(posting, rawStatus, options);
      results.push({
        id: posting.id,
        company: posting.company,
        role: posting.role,
        ok: true,
        trackerId: result.id,
        created: result.created,
      });
    } catch (err) {
      results.push({
        id: posting.id,
        company: posting.company,
        role: posting.role,
        ok: false,
        error: err.message,
        code: err.code || 'STATUS_WRITE_FAILED',
      });
    }
  }
  return {
    status: rawStatus,
    updated: results.filter((row) => row.ok).length,
    failed: results.filter((row) => !row.ok).length,
    results,
  };
}

/**
 * Point an existing tracker row at a generated CV. Never creates a row: an
 * untriaged posting should not become "applied" just because a PDF exists.
 *
 * @param {object} posting
 * @param {string} pdfRelative
 * @returns {string|null} tracker row id, or null when the row is absent
 */
export function setPostingPdf(posting, pdfRelative) {
  if (!posting) return null;
  const rows = readApplications(FILE.applications);
  const existing = findRow(posting, rows);
  if (!existing) return null;
  updateApplication(FILE.applications, existing.id, { pdf: String(pdfRelative) });
  invalidatePostings();
  return existing.id;
}

/** Resolve an output file the posting actually owns (no path traversal). */
export function ownedOutputFile(posting, filename) {
  const wanted = path.basename(String(filename || ''));
  const file = (posting?.packageFiles || []).find((item) => item.filename === wanted);
  if (file) return file.path;
  const fallback = path.join(DIR.output, wanted);
  return fs.existsSync(fallback) ? fallback : null;
}
