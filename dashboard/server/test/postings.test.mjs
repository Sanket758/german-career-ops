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
