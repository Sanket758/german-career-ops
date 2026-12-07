import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { jobFingerprint, evaluatedFingerprints } from './lib/jd-fingerprint.mjs';
import {
  slugify,
  parseInbox,
  parseScore,
  parseTrackerRows,
  allocateIds,
  artifactNames,
  makeFitGates,
  classifyFit,
  classifySeniority,
  isSeniorIcTitle,
  extractRequiredYears,
  parseLivenessOutput,
  hasProseApproval,
  selectCvVariant,
  parsePdfInfo,
  parseSyncCheck,
  diffVerify,
  buildTsvRow,
  finalizeLine,
  evaluateReadiness,
} from './lib/workflow-core.mjs';
import { countDigestOffers, buildDigestTsv } from './lib/digest.mjs';

const root = resolve(import.meta.dirname, '..');

test('countDigestOffers reads the URL column of a date-first digest TSV', () => {
  // The scanner writes date-first TSV rows with the URL at column index 5;
  // matching /^https?:\/\// on the whole line always returned 0.
  const tsv = buildDigestTsv({
    date: '2026-11-26',
    jobs: [
      { company: 'Acme', title: 'AI Engineer', location: 'Berlin', date: '2026-11-26', url: 'https://jobs.example.com/1', provider: 'greenhouse' },
      { company: 'Beta', title: 'ML Engineer', location: 'Munich', date: '2026-11-25', url: 'https://jobs.example.com/2', provider: 'lever' },
      { company: 'Gamma', title: 'Data Scientist', location: 'Remote', url: 'https://jobs.example.com/3', provider: 'workday' },
    ],
  });
  assert.equal(countDigestOffers(tsv), 3);
  // Header-only and empty digests count zero, not one.
  assert.equal(countDigestOffers('date\tcompany\ttitle\tlocation\tposted\turl\tprovider\n'), 0);
  assert.equal(countDigestOffers(''), 0);
  // Legacy format: bare http(s) URLs, one per line, still counted.
  assert.equal(countDigestOffers('https://jobs.example.com/a\nhttps://jobs.example.com/b\n'), 2);
});

test('parseInbox handles Pendientes, bare URLs, error lines and processed lines', () => {
  const text = `
## Pendientes
- [ ] https://jobs.example.com/1 | Acme | AI Engineer
- [ ] https://jobs.example.com/2
- [!] https://jobs.example.com/3 — Error: login required
- [ ] https://jobs.example.com/4 | UNRESOLVED — no ATS API evidence

## Processed
- [x] #143 | https://jobs.example.com/0 | Done Co | Engineer | 4.2/5 | PDF ✅
`;
  const items = parseInbox(text);
  assert.equal(items.filter((i) => i.state === 'pending').length, 3);
  assert.equal(items.filter((i) => i.state === 'error').length, 1);
  assert.equal(items.find((i) => i.url.endsWith('/1')).company, 'Acme');
  assert.equal(items.find((i) => i.url.endsWith('/1')).role, 'AI Engineer');
  assert.equal(items.find((i) => i.url.endsWith('/2')).company, '');
  assert.equal(items.find((i) => i.url.endsWith('/3')).state, 'error');
  assert.equal(items.find((i) => i.url.endsWith('/4')).company, '');
  assert.equal(items.find((i) => i.url.endsWith('/0')).state, 'processed');
});

test('parseInbox reads the real pipeline file without crashing', () => {
  const items = parseInbox(readFileSync(resolve(root, 'data/pipeline.md'), 'utf8'));
  const pending = items.filter((i) => i.state === 'pending' || i.state === 'error');
  assert.ok(pending.length > 0, 'real inbox has pending items');
  assert.ok(pending.every((i) => /^https?:\/\//.test(i.url)));
});

test('parseScore reads the report header format', () => {
  // Fixture is inline: historical reports are flushed out of reports/ daily.
  const report = '# Evaluation: Fixture\n\n**Date:** 2026-11-26\n**Score:** 3.8/5\n';
  assert.equal(parseScore(report), 3.8);
  assert.equal(parseScore('no score here'), null);
});

test('parseTrackerRows and allocateIds avoid collisions', () => {
  const rows = parseTrackerRows(readFileSync(resolve(root, 'data/applications.md'), 'utf8'));
  assert.ok(rows.length > 0);
  const max = Math.max(...rows.map((r) => r.num), 0);
  const ids = allocateIds(max, 3);
  assert.deepEqual(ids, [max + 1, max + 2, max + 3]);
  assert.equal(new Set(ids).size, 3);
});

test('artifactNames are distinct and conventional', () => {
  const names = artifactNames('E-work SPA', '2026-11-26');
  assert.equal(names.cvPdf, 'output/cv-e-work-spa-2026-11-26.pdf');
  assert.equal(names.letterPdf, 'output/cover-letter-e-work-spa-2026-11-26.pdf');
  assert.notEqual(names.cvPdf, names.letterPdf);
  assert.equal(slugify('A/B Corp!'), 'a-b-corp');
});

test('classifyFit uses the shared filters and never silently skips missing data', () => {
  const gates = makeFitGates({
    title_filter: {
      positive: ['AI', 'Software Engineer', 'Data Scientist'],
      negative: ['Senior', 'Manager', 'Lead'],
      role: ['Engineer', 'Scientist'],
    },
    location_filter: {
      positive: ['Berlin', 'Germany', 'Remote'],
      negative: ['US', 'Porto'],
    },
  });
  assert.equal(classifyFit({ role: 'Senior AI Engineer', location: 'Berlin' }, gates).reason, 'title');
  assert.equal(classifyFit({ role: 'AI Engineer', location: 'Porto' }, gates).reason, 'location');
  assert.equal(classifyFit({ role: 'AI Engineer Porto', location: 'Berlin' }, gates).reason, 'location-in-title');
  assert.equal(classifyFit({ role: 'AI Engineer' }, gates).reason, 'location-missing');
  assert.equal(classifyFit({ role: '' }, gates).reason, 'role-unknown');
  assert.equal(classifyFit({ role: 'AI Engineer', location: 'Berlin' }, gates).status, 'pass');
  assert.equal(classifySeniority('Principal Data Scientist').status, 'skip');
  assert.equal(classifySeniority('AI Engineer (Junior / Mid-Level)').status, 'pass');
  assert.equal(classifySeniority('Member of Technical Staff, ML Research').status, 'pass');
});

test('a Senior title is decided by the description, not the label', () => {
  // No JD text is needs-review, never a silent skip — the agent reads it.
  assert.deepEqual(classifySeniority('Senior AI Engineer'), { status: 'needs-review', reason: 'seniority-unverified' });
  // German boards routinely title a 3+ years posting "Senior …".
  assert.equal(classifySeniority('Senior AI Engineer', 'You bring 3+ years of professional experience with Python backends.').status, 'pass');
  assert.equal(classifySeniority('Senior Software Engineer', 'Du hast mind. 3 Jahre Berufserfahrung in der Softwareentwicklung.').status, 'pass');
  assert.equal(classifySeniority('Staff Engineer', 'We ask for a minimum of 2 years of hands-on experience.').status, 'pass');
  assert.equal(classifySeniority('Senior Data Engineer', 'You have 3-5 years of relevant experience.').status, 'pass');
  assert.equal(classifySeniority('Senior AI Engineer', 'You bring 3+ years of professional experience with Python backends.').reason, 'senior-title-3y-ask');
  // A genuinely senior ask still skips.
  assert.equal(classifySeniority('Senior AI Engineer', 'At least 7 years of professional experience required.').status, 'skip');
  assert.equal(classifySeniority('Senior AI Engineer', '5+ years of experience building distributed systems.').status, 'skip');
  // Org titles are a different job family: years of IC work never rescue them.
  assert.equal(classifySeniority('Engineering Manager', '3+ years of professional experience.').status, 'skip');
  assert.equal(classifySeniority('Technical Lead', '2-4 years of relevant experience.').status, 'skip');
  // A custom bar (e.g. more years on record) widens the pass window.
  assert.equal(classifySeniority('Senior AI Engineer', '6+ years of professional experience.', { candidateYears: 6 }).status, 'pass');
  assert.equal(classifySeniority('Senior AI Engineer', '6+ years of professional experience.', { candidateYears: 4 }).status, 'skip');
});

test('extractRequiredYears reads EN and DE requirements and takes the lower bound', () => {
  assert.equal(extractRequiredYears(''), null);
  assert.equal(extractRequiredYears('We build delightful products for retail.'), null);
  assert.equal(extractRequiredYears('You have 3+ years of professional experience.'), 3);
  assert.equal(extractRequiredYears('At least 5 years of relevant experience.'), 5);
  assert.equal(extractRequiredYears('3-5 years of experience in backend engineering.'), 3);
  assert.equal(extractRequiredYears('Minimum of 4 years, or a MSc plus equivalent experience.'), 4);
  assert.equal(extractRequiredYears('mind. 3 Jahre Berufserfahrung'), 3);
  assert.equal(extractRequiredYears('mindestens 2 Jahre Erfahrung mit Python'), 2);
  assert.equal(extractRequiredYears('Du bringst 4+ Jahre Berufserfahrung mit.'), 4);
  // Boilerplate that merely mentions years must not set a bar.
  assert.equal(extractRequiredYears('Founded 5 years ago, we are a team of 40 engineers.'), null);
});

test('isSeniorIcTitle selects only the titles the JD may overrule', () => {
  assert.equal(isSeniorIcTitle('Senior AI Engineer'), true);
  assert.equal(isSeniorIcTitle('Sr. Backend Engineer'), true);
  assert.equal(isSeniorIcTitle('Staff Software Engineer'), true);
  assert.equal(isSeniorIcTitle('Engineering Manager'), false);
  assert.equal(isSeniorIcTitle('Principal Data Scientist'), false);
  assert.equal(isSeniorIcTitle('AI Engineer'), false);
  assert.equal(isSeniorIcTitle('Member of Technical Staff, ML'), false);
});

test('parseLivenessOutput and prose approval', () => {
  const out = `Checking 2 URL(s)...\n✅ active     https://x/1\n❌ expired    https://x/2\n           pattern matched: expired\n`;
  assert.deepEqual(parseLivenessOutput(out), {
    'https://x/1': 'active',
    'https://x/2': 'expired',
  });
  assert.equal(hasProseApproval('body\n<!-- humanized: 2026-11-26 -->'), true);
  assert.equal(hasProseApproval('body'), false);
});

test('selectCvVariant picks ATS-gated variants, never guesses', () => {
  const variants = [
    '/pdfs/Candidate_AI_Engineer.pdf',
    '/pdfs/Candidate_Computer_Vision.pdf',
    '/pdfs/Candidate_Python_Engineer.pdf',
  ];
  assert.match(selectCvVariant('Computer Vision Engineer', variants).path, /Computer_Vision/);
  assert.match(selectCvVariant('Python Engineer', variants).path, /Python/);
  assert.equal(selectCvVariant('Data Engineer', variants).path, null);
});

test('poppler / sync / verify parsers', () => {
  assert.equal(parsePdfInfo('Title: x\nPages:           1\n'), 1);
  assert.equal(parsePdfInfo('no pdfinfo'), null);
  assert.equal(parseSyncCheck('All checks passed.').clean, true);
  assert.equal(parseSyncCheck('WARN: article-digest.md is old').clean, false);

  const baseline = '📊 Pipeline Health: 48 errors, 2 warnings';
  assert.equal(diffVerify(baseline, '📊 Pipeline Health: 48 errors, 2 warnings').ok, true);
  assert.equal(diffVerify(baseline, '📊 Pipeline Health: 50 errors, 2 warnings').ok, false);
});

test('buildTsvRow, finalizeLine and evaluateReadiness', () => {
  const row = buildTsvRow({
    id: 185,
    date: '2026-11-26',
    company: 'Acme',
    role: 'AI Engineer',
    score: '3.8/5',
    report: 'reports/185-acme-2026-11-26.md',
    cvPdf: 'output/cv-acme-2026-11-26.pdf',
    notes: 'workflow run smoke',
  });
  const cols = row.split('\t');
  assert.equal(cols.length, 9);
  assert.equal(cols[4], 'Evaluated');
  assert.equal(cols[7], '[185](reports/185-acme-2026-11-26.md)');

  const line = finalizeLine({
    url: 'https://x/job/1', company: 'Acme', role: 'AI Engineer',
    score: 3.8, report: 'reports/185-acme-2026-11-26.md',
    cvPdf: 'output/cv-acme-2026-11-26.pdf', letterPdf: 'output/cover-letter-acme-2026-11-26.pdf',
  });
  assert.match(line, /^- \[x\] #185 \| https:\/\/x\/job\/1 \| Acme \| AI Engineer \| 3.8\/5 \| PDF ✅$/);

  const facts = {
    reportExists: true, score: 3.8, minScore: 3.0,
    expired: false, fit: { status: 'pass', reason: 'fit-ok' }, clearanceRequired: false,
    proseApproved: true, styleTagged: true,
    cvPdf: { exists: true, pages: 2, hasText: true },
    maxCvPages: 2,
    letterPdf: { exists: true, pages: 1, hasText: true },
    distinctNames: true, syncClean: true, verifyDeltaOk: true,
    stagedRow: true, mergeOk: true,
  };
  assert.deepEqual(evaluateReadiness(facts), { verdict: 'READY', reasons: [] });
  assert.equal(evaluateReadiness({ ...facts, cvPdf: { exists: true, pages: 3, hasText: true } }).reasons.includes('cv-pdf-too-many-pages'), true);
  const blocked = evaluateReadiness({ ...facts, score: 2.5, proseApproved: false });
  assert.equal(blocked.verdict, 'BLOCKED');
  assert.ok(blocked.reasons.includes('score-below-3'));
  assert.ok(blocked.reasons.includes('prose-not-approved'));
});

test('job fingerprint ignores tracking params, fragments and trailing slashes', () => {
  const a = jobFingerprint({ url: 'https://Example.com/job/42?utm=x#top', company: 'Acme', role: 'AI Engineer' });
  const b = jobFingerprint({ url: 'https://example.com/job/42/', company: 'Acme', role: 'AI Engineer' });
  const c = jobFingerprint({ url: 'https://example.com/job/43', company: 'Acme', role: 'AI Engineer' });
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('identity-bearing query params keep distinct postings distinct', () => {
  // Greenhouse: the gh_jid is the only identity in the URL.
  const gh1 = jobFingerprint({ url: 'https://boards.greenhouse.io/wayve/jobs?gh_jid=8431005002' });
  const gh2 = jobFingerprint({ url: 'https://boards.greenhouse.io/wayve/jobs?gh_jid=8644800002' });
  assert.notEqual(gh1, gh2, 'two gh_jid values must never collapse');
  // SuccessFactors: career_job_req_id is the only identity; noise params exist too.
  const sf1 = jobFingerprint({ url: 'https://career5.successfactors.eu/career?company=fraunhofer&career_job_req_id=84000&lang=en' });
  const sf2 = jobFingerprint({ url: 'https://career5.successfactors.eu/career?career_job_req_id=84001&company=fraunhofer' });
  assert.notEqual(sf1, sf2);
  // Param order must not matter for the same job.
  const sf3 = jobFingerprint({ url: 'https://career5.successfactors.eu/career?company=fraunhofer&career_job_req_id=84000' });
  assert.equal(sf1, sf3);
  // Display-only params are still noise.
  const soft1 = jobFingerprint({ url: 'https://x.softgarden.io/job/68211261?jobDbPVId=288232031&l=de' });
  const soft2 = jobFingerprint({ url: 'https://x.softgarden.io/job/68211261?jobDbPVId=288232031' });
  assert.equal(soft1, soft2);
});

test('evaluated fingerprint index is built from reports', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jd-fingerprint-'));
  writeFileSync(
    join(dir, '001-acme-2026-11-26.md'),
    '# Evaluation: Acme — AI Engineer\n**URL:** https://example.com/job/42\n',
    'utf8',
  );
  const keys = evaluatedFingerprints(dir);
  assert.equal(keys.has(jobFingerprint({ url: 'https://example.com/job/42/?utm_source=digest' })), true);
  assert.equal(keys.has(jobFingerprint({ url: 'https://example.com/job/43' })), false);
});
