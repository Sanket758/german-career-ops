import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import yaml from 'js-yaml';
import {
  hasTerm,
  detectRoleFamily,
  detectHardSkips,
  extractSignals,
  extractPostedAt,
  scoreFreshness,
  scoreJobAgainstProfile,
} from './lib/jd-scoring.mjs';

const root = resolve(import.meta.dirname, '..');
const profile = yaml.load(readFileSync(resolve(root, 'config/profile.yml'), 'utf8'));

const strongJd = `
Senior is not required. We are a small startup in Berlin, 40 people.
You will build Python FastAPI services with Docker and PostgreSQL.
You will work on computer vision, object detection with YOLO and PyTorch,
image retrieval with FAISS and CLIP embeddings, and deploy on GCP Cloud Run.
Salary: €60,000-€70,000 per year. English working language. Junior/mid level.
`;

test('hasTerm respects short acronyms and word boundaries', () => {
  assert.equal(hasTerm('paid search', 'ai'), false);
  assert.equal(hasTerm('practical ai engineer', 'ai'), true);
  assert.equal(hasTerm('banking law', 'ki'), false);
  assert.equal(hasTerm('ros2 navigation', 'ros2'), true);
});

test('detectRoleFamily maps JD language to profile families', () => {
  assert.equal(detectRoleFamily('Computer Vision Engineer', strongJd), 'computer_vision');
  assert.equal(detectRoleFamily('Python Engineer', 'Build Python FastAPI REST APIs with Docker'), 'python_backend');
  assert.equal(detectRoleFamily('Unknown Role', 'General operations'), 'other');
});

test('hard skips require an explicit sentence and respect negation', () => {
  const hits = detectHardSkips('This is a Werkstudent position. We do not offer a Werkstudent program.', profile.hard_skips);
  assert.equal(hits.length, 1);
  assert.match(hits[0].quote, /This is a Werkstudent position/);
  assert.equal(detectHardSkips('Full-time role in Berlin.', profile.hard_skips).length, 0);
});

test('extractSignals parses salary, language and seniority', () => {
  const s = extractSignals(strongJd);
  assert.deepEqual(s.salary, { min: 60000, max: 70000, currency: 'EUR' });
  assert.equal(s.senior, false);
  assert.equal(s.germanLevel, null);
  assert.equal(extractSignals('Senior AI Engineer. Verhandlungssichere Deutschkenntnisse required.').germanLevel, 'C1');
});

test('strong JD scores high across dimensions with no hard skips', () => {
  const r = scoreJobAgainstProfile(strongJd, 'Computer Vision Engineer', profile);
  assert.equal(r.hardSkips.length, 0);
  assert.ok(r.triageScore >= 4, `triageScore=${r.triageScore}`);
  assert.equal(r.family, 'computer_vision');
  assert.equal(r.dimensions.comp.blueCardEligible, true);
  assert.equal(r.note.includes('advisory'), true);
});

test('missing salary is partial evidence, not a zero score', () => {
  const jd = 'Build computer vision models in Python with PyTorch, YOLO and OpenCV. Berlin, junior level.';
  const r = scoreJobAgainstProfile(jd, 'Computer Vision Engineer', profile);
  assert.equal(r.dimensions.comp.score, null);
  assert.equal(r.dimensions.comp.confidence, 'unknown');
  assert.ok(r.gaps.some((g) => g.startsWith('comp:')));
  assert.ok(r.triageScore > 0);
});

test('named must-haves with no evidence and excess years reduce the pre-score', () => {
  const jd = `Platform Engineer, Edge & Networking. 5+ years experience in SRE/DevOps/Cloud Infrastructure.
Strong software engineering skills (Go). Knowledge of BGP, Anycast, Envoy and Pulumi.
You will work on-call rotations for a global edge network.`;
  const r = scoreJobAgainstProfile(jd, 'Platform Engineer', profile);
  assert.ok(r.dimensions.cvMatch.gaps.length >= 3, JSON.stringify(r.dimensions.cvMatch.gaps));
  assert.ok(r.redFlags.flags.some((f) => f.flag.startsWith('years-required')));
  assert.ok(r.triageScore < 4, `triageScore=${r.triageScore}`);
});

test('posting age affects the advisory score (early to rise)', () => {
  const today = new Date().toISOString().slice(0, 10);
  const old = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
  assert.equal(extractPostedAt(`**Date:** ${today}`), today);
  assert.equal(scoreFreshness(today).delta, 0.3);
  assert.equal(scoreFreshness(old).delta, -1.0);
  assert.equal(scoreFreshness(null).confidence, 'unknown');
  const fresh = scoreJobAgainstProfile(`**Date:** ${today}\n${strongJd}`, 'Computer Vision Engineer', profile);
  const stale = scoreJobAgainstProfile(`**Date:** ${old}\n${strongJd}`, 'Computer Vision Engineer', profile);
  assert.ok(fresh.triageScore > stale.triageScore, `${fresh.triageScore} vs ${stale.triageScore}`);
});

test('Germany-only gate blocks non-DE locations unless sponsored or from an approved source', () => {
  const global = 'Platform Engineer. Location: Remote, Global. We hire anywhere in the world.';
  assert.ok(scoreJobAgainstProfile(global, 'Platform Engineer', profile).hardSkips
    .some((h) => h.rule === 'location-outside-germany-no-sponsorship'));

  const de = 'Platform Engineer. Location: Berlin, Germany. English working language.';
  assert.equal(scoreJobAgainstProfile(de, 'Platform Engineer', profile).hardSkips.length, 0);

  const sponsored = `${global}\nWe provide visa sponsorship for successful candidates.`;
  assert.equal(scoreJobAgainstProfile(sponsored, 'Platform Engineer', profile).hardSkips.length, 0);

  const allowProfile = { ...profile, visa_sponsorship_sources: ['sponsor.example'] };
  assert.equal(scoreJobAgainstProfile(global, 'Platform Engineer', allowProfile, 'https://sponsor.example/jobs/1').hardSkips.length, 0);
});

test('hard skip and red flags are surfaced together', () => {
  const jd = `Werkstudent computer vision role in Berlin.\nSenior principal engineer required.\nVerhandlungssichere Deutschkenntnisse required.\nSalary €40,000-€45,000.`;
  const r = scoreJobAgainstProfile(jd, 'Senior CV Engineer', profile);
  assert.ok(r.hardSkips.some((h) => h.rule === 'werkstudent'));
  assert.ok(r.redFlags.flags.some((f) => f.flag === 'senior-title'));
  assert.ok(r.redFlags.flags.some((f) => f.flag === 'c1-german'));
  assert.equal(r.confidence, 'Low');
  assert.ok(r.band === 'skip' || r.band === 'conditional');
});
