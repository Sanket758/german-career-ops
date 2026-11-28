import assert from 'node:assert/strict';
import test from 'node:test';
import { parseScanSummary } from '../lib/scan-job.mjs';

const sample = [
  'Portal Scan — 2026-11-28',
  'Companies scanned:     290',
  'Roles seen:            7364',
  'New matching roles:    7',
  'Errors:                4',
].join('\n');

test('scan summary is read from the scanner stdout', () => {
  assert.deepEqual(parseScanSummary(sample), {
    companies: 290,
    rolesSeen: 7364,
    newRoles: 7,
    errors: 4,
  });
});

test('a partial output never invents a role count', () => {
  const parsed = parseScanSummary('Portal Scan — 2026-11-28\n');
  assert.equal(parsed.newRoles, null);
  assert.equal(parsed.companies, null);
});
