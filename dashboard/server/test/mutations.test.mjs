import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tracker = path.join(os.tmpdir(), `career-ops-dashboard-test-${process.pid}.md`);
fs.writeFileSync(
  tracker,
  `# Applications Tracker

| # | Date | Company | Role | Score | Status | PDF | Report | Notes |
|---|------|---------|------|-------|--------|-----|--------|-------|
| 1 | 2026-11-01 | Other Co | Data Engineer | 3.0/5 | Evaluated | ❌ | ❌ | keep me |
`,
  'utf8',
);
process.env.DASHBOARD_TRACKER_FILE = tracker;

const { setPostingStatus, setPostingNotes, setPostingsStatus, setPostingPdf } = await import(
  '../lib/mutations.mjs'
);
const { readApplications } = await import('../../../scripts/lib/tracker-store.mjs');

const posting = {
  id: 'r001',
  reportNumber: 1,
  reportFile: '001-bliq-2026-11-26.md',
  company: 'Bliq',
  role: 'Autonomous Driving Engineer',
  score: 4.3,
  url: 'https://bliq.jobs.personio.com/job/2624734',
  packageFiles: [],
  trackerId: null,
};

test('a non-canonical status is rejected instead of written', () => {
  assert.throws(() => setPostingStatus(posting, 'Maybe later'), /not canonical/);
});

test('first status writes a new tracker row with the report link', () => {
  const result = setPostingStatus(posting, 'Applied');
  assert.equal(result.created, true);

  const row = readApplications(tracker).find((item) => item.company === 'Bliq');
  assert.ok(row);
  assert.equal(row.status, 'Applied');
  assert.equal(row.score, '4.3/5');
  assert.equal(row.report, '[001](reports/001-bliq-2026-11-26.md)');
  assert.match(row.notes, /Applied via dashboard/);
  assert.equal(row.job_url, posting.url);
});

test('a second status updates the same row instead of appending a duplicate', () => {
  const before = readApplications(tracker).length;
  const result = setPostingStatus(posting, 'Interview');
  assert.equal(result.created, false);
  assert.equal(readApplications(tracker).length, before);

  const rows = readApplications(tracker).filter((item) => item.company === 'Bliq');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'Interview');
});

test('a triage reason lands in notes and other rows are untouched', () => {
  const sunhat = {
    ...posting,
    id: 'r002',
    reportNumber: 2,
    reportFile: '002-sunhat-2026-11-26.md',
    company: 'Sunhat',
    role: 'AI Software Engineer',
    url: '',
  };
  const result = setPostingStatus(sunhat, 'Discarded', { reason: 'No longer available' });
  assert.equal(result.created, true);

  const rows = readApplications(tracker);
  const row = rows.find((item) => item.company === 'Sunhat');
  assert.equal(row.status, 'Discarded');
  assert.match(row.notes, /No longer available/);

  const untouched = rows.find((item) => item.company === 'Other Co');
  assert.equal(untouched.notes, 'keep me');
  assert.equal(untouched.status, 'Evaluated');
});

test('bulk status updates every posting and reports a partial failure', () => {
  const one = {
    ...posting,
    id: 'r010',
    reportNumber: 10,
    reportFile: '',
    company: 'Alpha',
    role: 'ML Engineer',
    url: '',
  };
  const two = {
    ...posting,
    id: 'r011',
    reportNumber: 11,
    reportFile: '',
    company: 'Beta',
    role: 'CV Engineer',
    url: '',
  };
  const result = setPostingsStatus([one, two], 'SKIP', { reason: 'Not relevant' });
  assert.equal(result.updated, 2);
  assert.equal(result.failed, 0);
  assert.equal(readApplications(tracker).filter((row) => ['Alpha', 'Beta'].includes(row.company)).length, 2);

  const again = setPostingsStatus([one, two], 'Applied');
  assert.equal(again.updated, 2);
  assert.equal(readApplications(tracker).filter((row) => ['Alpha', 'Beta'].includes(row.company)).length, 2);
  assert.throws(() => setPostingsStatus([one], 'Nope'), /not canonical/);
});

test('a scan posting never adopts a same-company fuzzy row', () => {
  const scan = {
    ...posting,
    id: 's1dr4lfi',
    origin: 'scan',
    reportNumber: null,
    reportFile: '',
    company: 'Other Co',
    role: 'Data Engineer II',
    url: 'https://jobs.example.com/other-co/data-engineer-ii',
    trackerId: null,
  };
  const result = setPostingStatus(scan, 'Discarded', { reason: 'No longer available' });
  assert.equal(result.created, true);

  const rows = readApplications(tracker).filter((row) => row.company === 'Other Co');
  assert.equal(rows.length, 2, 'the scan job gets its own row; the neighbour is untouched');
  const own = rows.find((row) => row.role === 'Data Engineer II');
  assert.ok(own, 'the new row carries the scan posting role');
  assert.equal(own.status, 'Discarded');
  assert.equal(own.job_url, scan.url);
  const neighbour = rows.find((row) => row.role === 'Data Engineer');
  assert.equal(neighbour.status, 'Evaluated');
  assert.equal(neighbour.notes, 'keep me');
});

test('a second triage on the same scan posting updates its own row', () => {
  const scan = {
    ...posting,
    id: 's1dr4lfi',
    origin: 'scan',
    reportNumber: null,
    reportFile: '',
    company: 'Other Co',
    role: 'Data Engineer II',
    url: 'https://jobs.example.com/other-co/data-engineer-ii',
    trackerId: null,
  };
  const before = readApplications(tracker).length;
  const result = setPostingStatus(scan, 'Applied');
  assert.equal(result.created, false);
  assert.equal(readApplications(tracker).length, before);

  const rows = readApplications(tracker).filter(
    (row) => row.company === 'Other Co' && row.role === 'Data Engineer II',
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'Applied');
});

test('a package PDF only updates an existing tracker row', () => {
  const alpha = readApplications(tracker).find((row) => row.company === 'Alpha');
  assert.ok(alpha);
  const alphaPosting = {
    ...posting,
    id: 'r010',
    reportFile: '',
    company: 'Alpha',
    role: 'ML Engineer',
    url: '',
  };
  assert.equal(setPostingPdf(alphaPosting, 'output/cv-alpha-2026-11-27.pdf'), alpha.id);
  const updated = readApplications(tracker).find((row) => row.company === 'Alpha');
  assert.equal(updated.pdf, 'output/cv-alpha-2026-11-27.pdf');

  const untracked = { ...alphaPosting, id: 'r012', company: 'Gamma', role: 'New Role' };
  assert.equal(setPostingPdf(untracked, 'output/cv-gamma.pdf'), null);
  assert.equal(readApplications(tracker).filter((row) => row.company === 'Gamma').length, 0);
});

test('notes save on a posting without a status row, creating it once', () => {
  const notesPosting = {
    ...posting,
    id: 'r004',
    reportNumber: 4,
    reportFile: '004-cloover-2026-11-26.md',
    company: 'Cloover',
    role: 'Senior Software Engineer',
    url: '',
  };
  setPostingNotes(notesPosting, 'Recruiter: Alex, follow up Tuesday');
  setPostingNotes(notesPosting, 'Recruiter: Alex, follow up Tuesday');

  const rows = readApplications(tracker).filter((item) => item.company === 'Cloover');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].notes, 'Recruiter: Alex, follow up Tuesday');
  assert.equal(rows[0].status, 'Evaluated');

  fs.unlinkSync(tracker);
});
