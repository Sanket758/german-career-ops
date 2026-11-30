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
