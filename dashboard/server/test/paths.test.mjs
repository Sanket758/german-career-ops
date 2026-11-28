import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { DIR, FILE, withinRevealRoot } from '../lib/paths.mjs';

test('the reveal whitelist allows report and output files only', () => {
  assert.equal(withinRevealRoot(path.join(DIR.reports, '001-bliq-2026-11-26.md')), path.join(DIR.reports, '001-bliq-2026-11-26.md'));
  assert.equal(withinRevealRoot(DIR.output), DIR.output);
  assert.equal(withinRevealRoot(path.join(DIR.jobDescriptions, 'x.md')), path.join(DIR.jobDescriptions, 'x.md'));
});

test('the reveal whitelist rejects traversal and unrelated files', () => {
  assert.equal(withinRevealRoot('/etc/passwd'), null);
  assert.equal(withinRevealRoot(path.join(DIR.reports, '..', 'data', 'applications.md')), null);
  assert.equal(withinRevealRoot(path.join(DIR.reports, '..', '..', 'secrets.env')), null);
  assert.equal(withinRevealRoot(''), null);
});

test('the tracker path can be overridden for tests', () => {
  assert.ok(FILE.applications.endsWith('applications.md'));
});
