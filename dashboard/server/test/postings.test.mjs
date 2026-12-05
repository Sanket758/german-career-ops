import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// Isolated process per test file (node --test): set overrides before imports.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dashboard-postings-'));
process.env.DASHBOARD_REPORTS_DIR = tmp;
process.env.DASHBOARD_TRACKER_FILE = path.join(tmp, 'applications.md');
process.env.DASHBOARD_LIVENESS_FILE = path.join(tmp, 'liveness.json');
process.env.DASHBOARD_DAILY_SCANS_DIR = path.join(tmp, 'scans');
process.env.DASHBOARD_JOB_DESCRIPTIONS_DIR = path.join(tmp, 'jds');
fs.mkdirSync(process.env.DASHBOARD_DAILY_SCANS_DIR, { recursive: true });
fs.mkdirSync(process.env.DASHBOARD_JOB_DESCRIPTIONS_DIR, { recursive: true });

const { buildPostings, invalidatePostings } = await import('../lib/postings.mjs');

test('repeated reads reuse the assembled postings until invalidated', () => {
  const first = buildPostings();
  const second = buildPostings();
  assert.strictEqual(second, first, 'unchanged sources must hit the cache');
  invalidatePostings();
  const third = buildPostings();
  assert.notStrictEqual(third, first, 'invalidation must rebuild');
  assert.deepEqual(third.postings, first.postings, 'rebuild is deterministic');
});

test('duplicate reports for one posting collapse into one row', () => {
  fs.writeFileSync(
    path.join(tmp, '900-dupco-2026-11-26.md'),
    [
      '# Evaluation: DupCo — AI Engineer',
      '**Score:** 4.0 / 5',
      '**Date:** 2026-11-26',
      '**URL:** https://example.com/jobs/dup-co',
      '',
    ].join('\n'),
    'utf8',
  );
  fs.writeFileSync(
    path.join(tmp, '901-dupco-2026-11-30.md'),
    [
      '# Evaluation: DupCo — AI Engineer',
      '**Score:** 3.5 / 5',
      '**Date:** 2026-11-30',
      '**URL:** https://example.com/jobs/dup-co?utm_source=scan',
      '',
    ].join('\n'),
    'utf8',
  );

  invalidatePostings();
  const matches = buildPostings().postings.filter((posting) => posting.company === 'DupCo');
  assert.equal(matches.length, 1, 'one URL must produce one posting');
  assert.equal(matches[0].reportNumber, 901, 'the newest evaluation is canonical');
  assert.equal(matches[0].score, 3.5);
  assert.equal(matches[0].duplicateReports.length, 1);
  assert.equal(matches[0].duplicateReports[0].reportNumber, 900);
});

test('a new report appears on the next build through the source fingerprint', () => {
  const before = buildPostings();
  assert.equal(before.postings.some((posting) => posting.id === 'r999'), false);

  fs.writeFileSync(
    path.join(tmp, '999-cacheco-2026-11-28.md'),
    [
      '# Evaluation: CacheCo — ML Engineer',
      '**Score:** 4.0 / 5',
      '**Date:** 2026-11-28',
      '**URL:** https://example.com/jobs/cache-co',
      '',
    ].join('\n'),
    'utf8',
  );

  const after = buildPostings();
  const added = after.postings.find((posting) => posting.id === 'r999');
  assert.ok(added, 'the new report should be in the rebuilt posting set');
  assert.equal(added.company, 'CacheCo');
  assert.equal(added.score, 4);
});

// Clera lists several engineering roles; "Software Engineer, Foundation" and
// "Software Engineer, Voice AI / Backend" match on company + role fuzzy
// matching, which is exactly how a triage click on the scan posting once
// discarded the Foundation row instead of its own job.
test('a scan posting inherits its tracker row and never a fuzzy neighbour', () => {
  const scanUrl = 'https://jobs.example.com/clera/0c902f05-voice-ai-backend';
  fs.writeFileSync(
    path.join(process.env.DASHBOARD_DAILY_SCANS_DIR, '2026-12-02.results.json'),
    JSON.stringify([
      {
        url: scanUrl,
        company: 'Clera',
        title: 'Software Engineer, Voice AI / Backend',
        location: 'Berlin',
        date: '2026-12-01',
        provider: 'ashby',
      },
    ]),
    'utf8',
  );
  fs.writeFileSync(
    path.join(process.env.DASHBOARD_JOB_DESCRIPTIONS_DIR, '2026-12-02-scores.json'),
    JSON.stringify({
      scored: [
        {
          company: 'Clera',
          title: 'Software Engineer, Voice AI / Backend',
          url: scanUrl,
          file: path.join(process.env.DASHBOARD_JOB_DESCRIPTIONS_DIR, 'clera.md'),
          triageScore: 4.5,
          band: 'strong',
          confidence: 'Medium',
        },
      ],
    }),
    'utf8',
  );
  fs.writeFileSync(
    process.env.DASHBOARD_TRACKER_FILE,
    [
      '# Applications Tracker',
      '',
      '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |',
      '|---|------|---------|------|-------|--------|-----|--------|-------|',
      `| 900 | 2026-12-02 | Clera | Software Engineer, Voice AI / Backend | N/A | Discarded | ❌ | ❌ | No longer available (dashboard 2026-12-02) | ${scanUrl} |`,
      '| 901 | 2026-10-30 | Clera | Software Engineer, Foundation | 4.1/5 | Evaluated | ❌ | reports/123.md | APPLY |  |',
      '',
    ].join('\n'),
    'utf8',
  );

  invalidatePostings();
  const { postings } = buildPostings();
  const clera = postings.filter((posting) => posting.company === 'Clera');
  assert.equal(clera.length, 2, 'the scan job and the URL-less tracker row are two postings');

  const scan = clera.find((posting) => posting.origin === 'scan');
  assert.ok(scan, 'the scan posting should exist');
  assert.equal(scan.status, 'Discarded', 'a discarded tracker row must show on the scan posting');
  assert.equal(scan.trackerId, '900');
  assert.match(scan.notes, /No longer available/);

  assert.equal(
    postings.some((posting) => posting.id === 't900'),
    false,
    'a claimed tracker row must not be re-emitted as a duplicate posting',
  );
  const foundation = postings.find((posting) => posting.id === 't901');
  assert.ok(foundation, 'the unclaimed tracker row stays its own posting');
  assert.equal(foundation.status, 'Evaluated', 'the neighbour row keeps its own status');
});
