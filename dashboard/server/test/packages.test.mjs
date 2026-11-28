import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { selectCoverLetter, selectResumeCv, slugify } from '../lib/packages.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'career-ops-packages-'));

function draft(filename, position, company = 'home24 SE') {
  fs.writeFileSync(
    path.join(dir, filename),
    `# Cover Letter — ${company}\n\n**Position:** ${position}\n**Company:** ${company}\n\n---\n\nDear team,\n`,
    'utf8',
  );
}

draft('cover-letter-home24-2026-11-27.md', 'Platform Engineer, AI Infrastructure (m/f/d)');
draft('cover-letter-flaconi-data-scientist-2026-11-27.md', 'Data Scientist with ML and AI', 'Flaconi');
draft('cover-letter-roboservice-2026-11-27.md', 'Robotics Software Engineer', 'Roboservice GmbH');

test('company slugs stay filename-safe', () => {
  assert.equal(slugify('home24 SE'), 'home24-se');
  assert.equal(slugify('  Bliq / AV  '), 'bliq-av');
  assert.equal(slugify('***'), '');
});

test('a legal-form suffix still finds the company draft', () => {
  const match = selectCoverLetter('home24 SE', dir, 'Platform Engineer, AI Infrastructure (m/f/d)');
  assert.equal(match?.filename, 'cover-letter-home24-2026-11-27.md');

  const gmbh = selectCoverLetter('Roboservice GmbH', dir, 'Robotics Software Engineer');
  assert.equal(gmbh?.filename, 'cover-letter-roboservice-2026-11-27.md');
});

test('a different role at the same company is never shipped', () => {
  assert.equal(selectCoverLetter('home24 SE', dir, 'Senior Data Engineer'), null);
  assert.equal(selectCoverLetter('Flaconi', dir, 'Business Automation Developer'), null);
});

test('an empty company or an unmatched company yields no draft', () => {
  assert.equal(selectCoverLetter('', dir, 'Any Role'), null);
  assert.equal(selectCoverLetter('Bliq', dir, 'Autonomous Driving Engineer'), null);
});

function resumeSource() {
  const paths = {};
  const source = {
    pdfPath: path.join(dir, 'master.pdf'),
    targeted: paths,
  };
  for (const key of ['ai_cv_agentic', 'computer_vision', 'software_engineer', 'python_software_ai', 'data_annotation']) {
    paths[key] = path.join(dir, `${key}.pdf`);
    fs.writeFileSync(paths[key], '%PDF-1.4\n', 'utf8');
  }
  fs.writeFileSync(source.pdfPath, '%PDF-1.4\n', 'utf8');
  return source;
}

test('the curated CV follows the role family', () => {
  const source = resumeSource();
  assert.equal(selectResumeCv({ role: 'Machine Learning Engineer' }, source).key, 'ai_cv_agentic');
  assert.equal(selectResumeCv({ role: 'MLOps Engineer' }, source).key, 'ai_cv_agentic');
  assert.equal(selectResumeCv({ role: 'Softwareingenieur:in KI Plattform' }, source).key, 'ai_cv_agentic');
  assert.equal(
    selectResumeCv({ role: 'Robotics Software Engineer (Junior)' }, source).key,
    'computer_vision',
  );
  assert.equal(
    selectResumeCv({ role: 'Business Automation Developer' }, source).key,
    'software_engineer',
  );
  assert.equal(selectResumeCv({ role: 'Python Backend Engineer' }, source).key, 'python_software_ai');
});

test('an unknown role uses the master PDF and a missing variant falls back', () => {
  const source = resumeSource();
  assert.equal(selectResumeCv({ role: 'Chief of Staff' }, source).key, 'master');
  fs.rmSync(source.targeted.ai_cv_agentic);
  assert.equal(
    selectResumeCv({ role: 'Machine Learning Engineer' }, source).key,
    'software_engineer',
  );
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
