/**
 * reports.mjs — turn the human-readable evaluation reports in `reports/`
 * into the posting objects the dashboard ranks and triages.
 *
 * The report is the product's own artefact, so it stays the source of truth
 * for score, archetype, legitimacy and the analysis. The tracker remains the
 * source of truth for status. Nothing is written here.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DIR } from './paths.mjs';
import {
  boldField,
  firstPath,
  flatten,
  numberedListAfter,
  section,
  simpleYaml,
  stripInline,
  tableObjects,
} from './markdown.mjs';

export const APPLY_THRESHOLD = 4;
export const CONSIDER_THRESHOLD = 3.5;

/**
 * Band derives from the holistic score, never from the pre-score, so the
 * dashboard ranks the same number the report's verdict uses.
 * @param {number|null} score
 * @returns {'apply'|'consider'|'pass'|'unscored'}
 */
export function scoreBand(score) {
  if (typeof score !== 'number' || Number.isNaN(score)) return 'unscored';
  if (score >= APPLY_THRESHOLD) return 'apply';
  if (score >= CONSIDER_THRESHOLD) return 'consider';
  return 'pass';
}

/**
 * @param {string} filename e.g. `001-bliq-2026-11-26.md`
 * @param {string} text
 * @param {{mtime?: Date}} [stat]
 * @returns {object|null}
 */
export function parseReport(filename, text, stat = {}) {
  const numberMatch = filename.match(/^(\d+)-/);
  if (!numberMatch) return null;

  const h1 = (String(text).match(/^#\s+Evaluation:\s*(.+)$/m) || [])[1] || '';
  const [companyRaw, ...roleParts] = h1.split(' — ');
  const company = companyRaw.trim();
  const role = roleParts.join(' — ').trim();

  const scoreRaw = boldField(text, 'Score');
  const scoreMatch = scoreRaw.match(/^(\d+(?:\.\d+)?)\s*\/\s*5/);
  const score = scoreMatch ? Number(scoreMatch[1]) : null;
  const scoreNote = stripInline(scoreRaw.replace(/^[\d.]+\s*\/\s*5\s*/, '').replace(/^—\s*/, ''));

  const date = boldField(text, 'Date') || (filename.match(/(\d{4}-\d{2}-\d{2})/) || [])[1] || '';
  const archetype = stripInline(boldField(text, 'Archetype'));
  const legitimacy = stripInline(boldField(text, 'Legitimacy'));
  const url = boldField(text, 'URL');
  const pdf = stripInline(boldField(text, 'PDF'));

  const machineBlock = (String(text).match(/##\s+Machine Summary[\s\S]*?```yaml\s*([\s\S]*?)```/) || [])[1] || '';
  const machine = simpleYaml(machineBlock);

  const summaryTable = tableObjects(section(text, '## A) Role Summary'));
  const summary = Object.fromEntries(
    summaryTable.map((row) => [
      (row.Field || '').toLowerCase().replace(/[^a-z0-9]/g, ''),
      (row.Value || '').trim(),
    ]),
  );

  const prescoreRows = tableObjects(section(text, '## Pre-score (deterministic)'))
    .filter((row) => row.Dimension)
    .map((row) => ({
      dimension: stripInline(row.Dimension),
      score: stripInline(row.Score || ''),
      confidence: stripInline(row.Confidence || ''),
      evidence: stripInline(row['Evidence / gap'] || ''),
    }));

  const triageMatch = String(text).match(/`?triageScore`?\s*([\d.]+)/i);
  const triageScore = triageMatch ? Number(triageMatch[1]) : (typeof machine.prescore === 'number' ? machine.prescore : null);

  const gaps = numberedListAfter(text, '**Gaps, ranked:**');
  const keywords = flatten(section(text, '## Extracted Keywords'))
    .split(',')
    .map((word) => word.trim())
    .filter(Boolean);

  return {
    number: Number(numberMatch[1]),
    filename,
    path: path.join(DIR.reports, filename),
    date,
    company: company || 'Unknown company',
    role: role || '(role not stated)',
    score,
    scoreNote,
    band: scoreBand(score),
    archetype,
    legitimacy,
    confidence: stripInline(machine.confidence || ''),
    confidenceGaps: Array.isArray(machine.confidence_gaps) ? machine.confidence_gaps : [],
    blueCardEligible: machine.blue_card_eligible === true,
    workAuth: stripInline(machine.work_auth || ''),
    prescore: triageScore,
    prescoreRows,
    url,
    pdf,
    pdfPath: firstPath(pdf),
    location: stripInline(summary['remote'] || summary['location'] || ''),
    seniority: stripInline(summary['seniority'] || ''),
    domain: stripInline(summary['domain'] || ''),
    function: stripInline(summary['function'] || ''),
    teamSize: stripInline(summary['team size'] || ''),
    tldr: stripInline(summary['tldr'] || ''),
    gaps,
    keywords,
    reportPath: `reports/${filename}`,
    modified: stat.mtime ? stat.mtime.toISOString() : null,
  };
}

/**
 * Parsed reports keyed by filename. Parsing is the most expensive part of
 * building the posting model, and reports change far less often than the
 * dashboard is loaded, so an unchanged file is reused. The signature is
 * mtime + size: an edited report always reparses.
 * @type {Map<string, {mtimeMs: number, size: number, parsed: object}>}
 */
const reportCache = new Map();

/**
 * Read every evaluation report, newest first, tolerating broken files.
 * @returns {object[]}
 */
export function loadReports() {
  if (!fs.existsSync(DIR.reports)) {
    reportCache.clear();
    return [];
  }
  const names = fs.readdirSync(DIR.reports).filter((name) => name.endsWith('.md'));
  const present = new Set(names);
  for (const name of reportCache.keys()) {
    if (!present.has(name)) reportCache.delete(name);
  }

  return names
    .map((name) => {
      const file = path.join(DIR.reports, name);
      try {
        const stat = fs.statSync(file);
        if (!stat.isFile()) {
          reportCache.delete(name);
          return null;
        }
        const cached = reportCache.get(name);
        if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
          return cached.parsed;
        }
        const parsed = parseReport(name, fs.readFileSync(file, 'utf8'), stat);
        if (!parsed) {
          reportCache.delete(name);
          return null;
        }
        reportCache.set(name, { mtimeMs: stat.mtimeMs, size: stat.size, parsed });
        return parsed;
      } catch {
        reportCache.delete(name);
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.number - a.number);
}

/** Drop the parse cache. Exported for tests that rewrite a report in place. */
export function clearReportCache() {
  reportCache.clear();
}
