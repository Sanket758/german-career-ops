#!/usr/bin/env node
/**
 * tracker-rules.mjs — single source of truth for tracker vocabulary rules.
 *
 * Used by the dashboard API and the tracker merge script so that status
 * canonicalisation, score parsing and company/role matching behave identically
 * regardless of which writer touched `data/applications.md`.
 *
 * No imports, no filesystem access: safe to copy into the E2E sandbox.
 */

/** The 8 canonical statuses from templates/states.yml, in flow order. */
export const CANONICAL_STATUSES = [
  'Evaluated',
  'Applied',
  'Responded',
  'Interview',
  'Offer',
  'Rejected',
  'Discarded',
  'SKIP',
];

/** Legacy / Spanish / hand-edited aliases → canonical status. */
export const STATUS_ALIASES = {
  evaluada: 'Evaluated',
  condicional: 'Evaluated',
  hold: 'Evaluated',
  evaluar: 'Evaluated',
  verificar: 'Evaluated',
  aplicado: 'Applied',
  enviada: 'Applied',
  aplicada: 'Applied',
  sent: 'Applied',
  respondido: 'Responded',
  entrevista: 'Interview',
  oferta: 'Offer',
  rechazado: 'Rejected',
  rechazada: 'Rejected',
  descartado: 'Discarded',
  descartada: 'Discarded',
  cerrada: 'Discarded',
  cancelada: 'Discarded',
  'no aplicar': 'SKIP',
  no_aplicar: 'SKIP',
  skip: 'SKIP',
  skipped: 'SKIP',
  monitor: 'SKIP',
  'geo blocker': 'SKIP',
  bookmarked: 'Evaluated',
  screening: 'Responded',
  accepted: 'Offer',
  withdrawn: 'Discarded',
  interviewing: 'Interview',
};

const CANONICAL_LOWER = new Map(
  CANONICAL_STATUSES.map((status) => [status.toLowerCase(), status]),
);

/** Progression rank used when a higher-score duplicate supersedes an older row. */
export const STATUS_RANK = {
  Evaluated: 0,
  Applied: 1,
  Responded: 2,
  Interview: 3,
  Offer: 4,
  Rejected: 5,
  Discarded: 6,
  SKIP: 7,
};

/**
 * Strip markdown decoration and trailing dates from a raw status cell.
 * @param {unknown} raw
 * @returns {string}
 */
function cleanStatus(raw) {
  return String(raw ?? '')
    .replace(/\*\*/g, '')
    .replace(/\s+\d{4}-\d{2}-\d{2}.*$/, '')
    .trim();
}

/**
 * Classify a raw status without guessing.
 * @param {unknown} raw
 * @returns {{status: string|null, unknown: boolean, moveToNotes?: string}}
 */
export function classifyStatus(raw) {
  const original = String(raw ?? '').trim();
  const clean = cleanStatus(raw);
  const lower = clean.toLowerCase();

  if (!clean || clean === '—' || clean === '-') return { status: null, unknown: true };

  if (CANONICAL_LOWER.has(lower)) return { status: CANONICAL_LOWER.get(lower), unknown: false };
  if (STATUS_ALIASES[lower]) return { status: STATUS_ALIASES[lower], unknown: false };

  // DUPLICADO / Repost variants are end states, but keep the raw text in notes.
  if (/^(duplicado|dup|repost)/i.test(clean)) {
    return { status: 'Discarded', unknown: false, moveToNotes: original };
  }
  if (/geo.?blocker/i.test(clean)) return { status: 'SKIP', unknown: false };
  if (/^aplicado\s+\d{4}/i.test(original)) return { status: 'Applied', unknown: false };
  if (/^rechazad?o\s+\d{4}/i.test(original)) return { status: 'Rejected', unknown: false };

  return { status: null, unknown: true };
}

/**
 * Normalise a raw status to a canonical value. Unknown values degrade to
 * 'Evaluated' so a hand-edited tracker never crashes status lookups.
 * @param {unknown} raw
 * @returns {string} one of CANONICAL_STATUSES
 */
export function normalizeStatus(raw) {
  return classifyStatus(raw).status ?? 'Evaluated';
}

/**
 * merge-tracker.mjs-compatible alias: normalises and warns on unknown input.
 * @param {unknown} raw
 * @returns {string} one of CANONICAL_STATUSES
 */
export function validateStatus(raw) {
  const result = classifyStatus(raw);
  if (result.unknown) {
    console.warn(`⚠️  Non-canonical status "${String(raw ?? '')}" → defaulting to "Evaluated"`);
  }
  return result.status ?? 'Evaluated';
}

/** @param {string} status */
export function isCanonicalStatus(status) {
  return CANONICAL_STATUSES.includes(String(status));
}

/**
 * Parse a score cell like "**4.4/5**", "N/A" or "DUP" into a number.
 * @param {unknown} value
 * @returns {number} 0 when no numeric value is present
 */
export function parseScore(value) {
  const match = String(value ?? '').replace(/\*\*/g, '').match(/([\d.]+)/);
  return match ? parseFloat(match[1]) : 0;
}

/**
 * Company key used for duplicate detection.
 * @param {unknown} name
 * @returns {string}
 */
export function normalizeCompany(name) {
  return String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Drop generic noise (gender suffixes, salary, "verification", remote) and
 * check enough meaningful word overlap to call two role titles the same job.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
/**
 * Stricter role identity for a known company: exact normalized titles and
 * containment count, then fall back to the word-overlap matcher. Without this,
 * a short title such as "ML Engineer" (only one word longer than 3 chars)
 * never matches itself and triage creates a duplicate tracker row.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function roleMatches(a, b) {
  const normalize = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const left = normalize(a);
  const right = normalize(b);
  if (!left || !right) return false;
  if (left === right) return true;
  if (left.length >= 6 && right.length >= 6 && (left.includes(right) || right.includes(left))) {
    return true;
  }
  return roleFuzzyMatch(a, b);
}

export function roleFuzzyMatch(a, b) {
  const strip = (s) => String(s ?? '')
    .toLowerCase()
    .replace(
      /\(m\/w\/d\)|\(w\/m\/d\)|\(f\/m\/d\)|\(m\/f\/d\)|\(f\/m\/x\)|m\/w\/d|all gender|alle geschlechter|with verification|verification/g,
      ' ',
    )
    .replace(/\d[\d.,]*\s*€|\d[\d.,]*\s*euro|\bremote\b/g, ' ');
  const wordsA = strip(a).split(/\s+/).filter((w) => w.length > 3);
  const wordsB = strip(b).split(/\s+/).filter((w) => w.length > 3);
  const overlap = wordsA.filter((w) => wordsB.some((wb) => wb.includes(w) || w.includes(wb)));
  return overlap.length >= 2;
}

/**
 * Extract the report number from a markdown link like `[42](reports/42.md)`.
 * @param {unknown} report
 * @returns {number|null}
 */
export function extractReportNum(report) {
  const match = String(report ?? '').match(/\[(\d+)\]/);
  return match ? parseInt(match[1], 10) : null;
}

/**
 * Extract a LinkedIn jobId from a notes cell.
 * @param {unknown} notes
 * @returns {string|null}
 */
export function extractLinkedInJobId(notes) {
  return String(notes ?? '').match(/\bjobId=(\d+)\b/i)?.[1] ?? null;
}

/**
 * First http(s) URL in a chunk of text.
 * @param {unknown} text
 * @returns {string}
 */
export function extractFirstUrl(text) {
  const match = String(text ?? '').match(/https?:\/\/[^\s|)]+/);
  return match ? match[0] : '';
}
