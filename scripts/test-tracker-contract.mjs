#!/usr/bin/env node
/**
 * Contract tests for the shared tracker reader/writer.
 *
 * Run: node --test scripts/test-tracker-contract.mjs
 * These tests are pure (strings and temp files only) — they never touch
 * data/applications.md.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  parseApplications,
  parseApplicationsWithMeta,
  serializeRow,
  splitCells,
  escapeCell,
  appendApplication,
  updateApplication,
} from './lib/tracker-store.mjs';
import {
  CANONICAL_STATUSES,
  normalizeStatus,
  classifyStatus,
  parseScore,
  normalizeCompany,
  roleFuzzyMatch,
  roleMatches,
  extractReportNum,
  extractLinkedInJobId,
} from './lib/tracker-rules.mjs';

const HEADER = '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |';
const SEPARATOR = '|---|------|---------|------|-------|--------|-----|--------|-------|';

const GOLDEN = [
  '# Applications Tracker',
  '',
  HEADER,
  SEPARATOR,
  '| 1 | 2026-11-01 | Alpha GmbH | ML Engineer | 4.2/5 | Applied | [PDF](reports/a.pdf) | [12](reports/12.md) | first row |',
  '| 2 | 2026-11-02 | Beta AG | Data Engineer | 3.1/5 | Evaluated | ❌ | N/A |  |',
  '| 3 | 2026-11-03 | Gamma | CV Engineer | N/A | SKIP | ❌ | N/A | third | https://jobs.example.com/3 |',
  '',
].join('\n');

test('golden fixture parses every data row with aligned columns', () => {
  const rows = parseApplications(GOLDEN);
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((r) => [r.id, r.company, r.status, r.report]),
    [
      ['1', 'Alpha GmbH', 'Applied', '[12](reports/12.md)'],
      ['2', 'Beta AG', 'Evaluated', 'N/A'],
      ['3', 'Gamma', 'SKIP', 'N/A'],
    ],
  );
  assert.equal(rows[2].job_url, 'https://jobs.example.com/3');
});

test('empty interior cells do not shift later columns', () => {
  const text = [HEADER, SEPARATOR, '| 9 | 2026-11-04 | Empty Cells | Role |  |  |  |  | keep me |'].join('\n');
  const [row] = parseApplications(text);
  assert.equal(row.score, '');
  assert.equal(row.status, '');
  assert.equal(row.pdf, '');
  assert.equal(row.report, '');
  assert.equal(row.notes, 'keep me');
});

test('a row containing "Company" or "---" in a cell is NOT skipped', () => {
  const text = [
    HEADER,
    SEPARATOR,
    '| 10 | 2026-11-05 | Company & Co | Engineer --- Senior | 4.0/5 | Applied | ❌ | N/A | mentions --- and Company |',
  ].join('\n');
  const rows = parseApplications(text);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].company, 'Company & Co');
  assert.equal(rows[0].role, 'Engineer --- Senior');
});

test('escaped pipes and newlines round-trip through serializeRow', () => {
  const row = {
    id: '11',
    date: '2026-11-06',
    company: 'Pipe | Co',
    role: 'Engineer\nSecond line',
    score: '4.5/5',
    status: 'Applied',
    pdf: '❌',
    report: 'N/A',
    notes: 'a | b',
  };
  const line = serializeRow(row);
  assert.equal(splitCells(line).length, 9);
  const [parsed] = parseApplications([HEADER, SEPARATOR, line].join('\n'));
  assert.equal(parsed.company, 'Pipe | Co');
  assert.equal(parsed.role, 'Engineer\nSecond line');
  assert.equal(parsed.notes, 'a | b');
  assert.equal(escapeCell('x|y'), 'x\\|y');
});

test('unwrapped job_url column is preserved on write and read', () => {
  const line = serializeRow({
    id: '12', date: '2026-11-07', company: 'Url Co', role: 'CV Engineer',
    score: 'N/A', status: 'Evaluated', pdf: '❌', report: 'N/A', notes: '',
    job_url: 'https://example.com/job?id=1',
  });
  assert.equal(splitCells(line).length, 10);
  const [parsed] = parseApplications([HEADER, SEPARATOR, line].join('\n'));
  assert.equal(parsed.job_url, 'https://example.com/job?id=1');
  assert.equal(parsed.notes, '');
});

test('legacy URL-in-notes rows still expose job_url', () => {
  const text = [HEADER, SEPARATOR, '| 13 | 2026-11-08 | Old Co | Role | N/A | Applied | ❌ | N/A | see https://jobs.example.com/old |'].join('\n');
  const [row] = parseApplications(text);
  assert.equal(row.job_url, 'https://jobs.example.com/old');
});

test('temp-file append and update keep other rows intact', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tracker-contract-'));
  const file = path.join(dir, 'applications.md');
  try {
    fs.writeFileSync(file, GOLDEN, 'utf8');
    const id = appendApplication(file, {
      date: '2026-11-09', company: 'New | Co', role: 'Role', score: 'N/A',
      status: 'Evaluated', pdf: '❌', report: 'N/A', notes: '',
      job_url: 'https://example.com/new',
    });
    assert.equal(id, 4);
    assert.equal(updateApplication(file, '2', { status: 'Applied', notes: 'updated' }), true);
    const rows = parseApplications(fs.readFileSync(file, 'utf8'));
    assert.equal(rows.length, 4);
    assert.equal(rows[0].company, 'Alpha GmbH');
    assert.equal(rows[1].status, 'Applied');
    assert.equal(rows[1].notes, 'updated');
    assert.equal(rows[3].company, 'New | Co');
    assert.equal(rows[3].job_url, 'https://example.com/new');
    assert.equal(updateApplication(file, 'missing', { status: 'SKIP' }), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parseApplicationsWithMeta exposes the original line number', () => {
  const rows = parseApplicationsWithMeta(GOLDEN);
  assert.deepEqual(rows.map((r) => r.__line), [4, 5, 6]);
  assert.ok(!Object.prototype.hasOwnProperty.call(parseApplications(GOLDEN)[0], '__line'));
});

test('merge-tracker propagates advanced status/PDF on higher-score duplicates', async () => {
  const { mergeDuplicate } = await import('./merge-tracker.mjs');
  const merged = mergeDuplicate(
    { num: 5, score: '3.0/5', status: 'Evaluated', pdf: '❌', report: 'N/A' },
    {
      date: '2026-11-10', company: 'Co', role: 'Role', score: '4.5/5',
      status: 'Applied', pdf: '[PDF](reports/x.pdf)', report: '[9](reports/9.md)',
      notes: 're-evaluated',
    },
  );
  assert.equal(merged.shouldUpdate, true);
  assert.equal(merged.status, 'Applied');
  assert.equal(merged.pdf, '[PDF](reports/x.pdf)');
  assert.equal(merged.report, '[9](reports/9.md)');
  assert.match(merged.notes, /Re-eval 2026-11-10 \(3→4\.5\)/);

  const notBetter = mergeDuplicate(
    { num: 6, score: '4.5/5', status: 'Applied', pdf: '[PDF](reports/y.pdf)' },
    {
      date: '2026-11-11', company: 'Co', role: 'Role', score: '4.0/5',
      status: 'Evaluated', pdf: '❌', report: 'N/A', notes: '',
    },
  );
  assert.equal(notBetter.shouldUpdate, false);
  assert.equal(notBetter.status, 'Applied');
});

test('Gmail status-only TSV at equal score advances status and keeps the higher score', async () => {
  const { mergeDuplicate } = await import('./merge-tracker.mjs');
  const equal = mergeDuplicate(
    {
      num: 7, date: '2026-11-01', company: 'Gmail Co', role: 'AI Engineer',
      score: '4.2/5', status: 'Evaluated', pdf: '❌', report: 'N/A',
      notes: 'original application',
    },
    {
      date: '2026-11-26', company: 'Gmail Co', role: 'AI Engineer',
      score: '4.2/5', status: 'Applied', pdf: '❌', report: 'N/A',
      notes: 'Gmail reply detected',
    },
  );
  assert.equal(equal.shouldUpdate, true);
  assert.equal(equal.status, 'Applied');
  assert.equal(equal.score, '4.2/5');
  assert.equal(equal.date, '2026-11-01');
  assert.match(equal.notes, /Status update 2026-11-26 \(Evaluated → Applied\)/);

  // A lower incoming score must not overwrite the curated score either.
  const lower = mergeDuplicate(
    {
      num: 8, date: '2026-11-01', company: 'Gmail Co', role: 'AI Engineer',
      score: '4.8/5', status: 'Applied', pdf: '[PDF](reports/a.pdf)', report: '[12](reports/12.md)',
      notes: 'original',
    },
    {
      date: '2026-11-26', company: 'Gmail Co', role: 'AI Engineer',
      score: '3.0/5', status: 'Interview', pdf: '❌', report: 'N/A',
      notes: 'Gmail interview invite',
    },
  );
  assert.equal(lower.shouldUpdate, true);
  assert.equal(lower.status, 'Interview');
  assert.equal(lower.score, '4.8/5');
  assert.equal(lower.report, '[12](reports/12.md)');
  assert.equal(lower.pdf, '[PDF](reports/a.pdf)');
});

test('tracker-rules canonicalisation, aliases and helpers', () => {
  assert.equal(CANONICAL_STATUSES.length, 8);
  assert.equal(normalizeStatus('**Aplicado** 2026-01-01'), 'Applied');
  assert.equal(normalizeStatus('evaluada'), 'Evaluated');
  assert.equal(normalizeStatus('no aplicar'), 'SKIP');
  assert.equal(normalizeStatus('totally unknown'), 'Evaluated');
  assert.deepEqual(classifyStatus('totally unknown'), { status: null, unknown: true });
  assert.equal(classifyStatus('DUPLICADO #4').moveToNotes, 'DUPLICADO #4');
  assert.equal(parseScore('**4.4/5**'), 4.4);
  assert.equal(normalizeCompany('A/B GmbH!'), 'abgmbh');
  assert.equal(roleFuzzyMatch('Senior AI Engineer (m/w/d)', 'Senior AI Engineer, Python'), true);
  assert.equal(roleMatches('ML Engineer', 'ML Engineer'), true);
  assert.equal(roleMatches('CV Engineer', 'CV Engineer (m/f/d)'), true);
  assert.equal(roleMatches('ML Engineer', 'Data Engineer'), false);
  assert.equal(extractReportNum('[42](reports/42.md)'), 42);
  assert.equal(extractLinkedInJobId('Easy Apply; jobId=12345'), '12345');
});
