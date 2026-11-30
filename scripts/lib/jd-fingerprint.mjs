/**
 * jd-fingerprint.mjs — stable identity for a job posting across scans and reports.
 *
 * URL identity is the primary key: scheme, `www`, query strings, fragments and
 * trailing slashes are ignored. When a row has no usable URL, company + role
 * is the fallback. A SHA-256 prefix keeps the key short and collision-safe
 * enough for a few thousand postings.
 *
 * This is deliberately not a hash of the JD body: the same posting arrives as
 * ATS JSON on one source and rendered HTML on another, so raw text differs.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function normalizeJobUrl(value) {
  return String(value ?? '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

function normalizeIdentity(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** @param {{url?: string, company?: string, role?: string}} job */
export function jobFingerprint({ url = '', company = '', role = '' } = {}) {
  const identity = normalizeJobUrl(url) || `${normalizeIdentity(company)}|${normalizeIdentity(role)}`;
  return createHash('sha256').update(identity).digest('hex').slice(0, 16);
}

/**
 * Fingerprints of every already-evaluated posting, derived from the reports
 * themselves so the index cannot drift from the source of truth.
 */
export function evaluatedFingerprints(reportsDir) {
  const keys = new Set();
  if (!fs.existsSync(reportsDir)) return keys;
  for (const name of fs.readdirSync(reportsDir).filter((file) => file.endsWith('.md'))) {
    try {
      const text = fs.readFileSync(path.join(reportsDir, name), 'utf8');
      const url = (text.match(/^\*\*URL:\*\*\s*(.+)$/m) || [])[1] || '';
      const h1 = (text.match(/^#\s+Evaluation:\s*(.+)$/m) || [])[1] || '';
      const [company = '', ...rest] = h1.split(' — ');
      keys.add(jobFingerprint({ url, company, role: rest.join(' — ') }));
    } catch {
      // A broken report cannot be used as an index entry; ignore it.
    }
  }
  return keys;
}
