import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { DIR } from '../lib/paths.mjs';
import { loadReports, parseReport, scoreBand } from '../lib/reports.mjs';

test('score bands follow the same thresholds as the scanner', () => {
  assert.equal(scoreBand(4.5), 'apply');
  assert.equal(scoreBand(4), 'apply');
  assert.equal(scoreBand(3.99), 'consider');
  assert.equal(scoreBand(3.5), 'consider');
  assert.equal(scoreBand(3.49), 'pass');
  assert.equal(scoreBand(null), 'unscored');
});

test('the real Bliq report parses into a complete posting', () => {
  const file = path.join(DIR.reports, '001-bliq-2026-11-26.md');
  const report = parseReport('001-bliq-2026-11-26.md', fs.readFileSync(file, 'utf8'), {
    mtime: fs.statSync(file).mtime,
  });

  assert.equal(report.number, 1);
  assert.equal(report.company, 'Bliq');
  assert.match(report.role, /Autonomous Driving Engineer/);
  assert.equal(report.score, 4.3);
  assert.equal(report.band, 'apply');
  assert.match(report.url, /^https:\/\//);
  assert.equal(report.location, 'On-site (vehicle work)');
  assert.equal(report.confidence, 'Medium');
  assert.equal(report.prescoreRows.length, 5);
  assert.equal(report.gaps.length, 3);
  assert.ok(report.keywords.includes('ROS2'));
  assert.match(report.tldr, /AV stack/);
});

test('a report with no score degrades to unscored instead of zero', () => {
  const text = `# Evaluation: 5U AI — Founding AI Engineer

**Date:** 2026-11-26
**Archetype:** Undetermined — no job description retrievable
**Score:** N/A (JD unreachable)
**Legitimacy:** Proceed with Caution
**URL:** https://example.com/job

## Machine Summary

\`\`\`yaml
score: N/A
confidence: Low
prescore: 3.4
legitimacy: Proceed with Caution
work_auth: unverified
blue_card_eligible: false
\`\`\`
`;
  const report = parseReport('011-5u-ai-2026-11-26.md', text);
  assert.equal(report.score, null);
  assert.equal(report.band, 'unscored');
  assert.equal(report.company, '5U AI');
  assert.equal(report.prescore, 3.4);
  assert.equal(report.confidence, 'Low');
});

test('loadReports returns the current evaluation set with unique report numbers', () => {
  const reports = loadReports();
  assert.ok(reports.length > 0);
  const numbers = new Set(reports.map((report) => report.filename));
  assert.equal(numbers.size, reports.length);
  assert.ok(reports.every((report) => report.company && report.role));
});
