#!/usr/bin/env node
/**
 * Sandbox data root for the JobTrackr E2E suite.
 *
 * The dashboard API (dashboard/server/api.mjs) derives its project root from
 * its own location: `path.resolve(__dirname, '..', '..')`. It therefore reads
 * AND WRITES data/applications.md relative to wherever the server file lives.
 *
 * To keep the user's real tracker untouched, the suite runs the API from a
 * throwaway sandbox root that mirrors the repo layout:
 *
 *   <sandbox>/dashboard/server/api.mjs   (copy — its __dirname decides the root)
 *   <sandbox>/scripts/lib/*.mjs          (copies — the shared tracker modules
 *                                        imported by api.mjs relative to itself)
 *   <sandbox>/dashboard/node_modules     (symlink — express comes from the repo)
 *   <sandbox>/data/                      (seeded copy of the real data dir)
 *   <sandbox>/config/                    (seeded copy of config/profile.yml)
 *   <sandbox>/.pristine/                 (pre-seed snapshot used to reset state)
 *
 * Usage:
 *   node e2e/scripts/sandbox.mjs prepare   # (re)build the sandbox from the repo
 *   node e2e/scripts/sandbox.mjs reset     # restore the pristine tracker
 *   node e2e/scripts/sandbox.mjs status    # print what the sandbox contains
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** dashboard/ */
export const DASHBOARD_DIR = path.resolve(__dirname, '..', '..');
/** repo root */
export const PROJECT_ROOT = path.resolve(DASHBOARD_DIR, '..');
/** throwaway root the E2E API server runs from */
export const SANDBOX_ROOT =
  process.env.E2E_SANDBOX_ROOT || '/tmp/opencode/jobtrackr-e2e';

/** Files copied from the real data dir into the sandbox. */
const SEEDED_DATA_FILES = [
  'applications.md',
  'session-state.json',
  'pipeline.md',
  'scan-history.tsv',
];

/** Minimal tracker used when the repo has no data/applications.md yet. */
const EMPTY_TRACKER = `# Applications Tracker

| # | Date | Company | Role | Score | Status | PDF | Report | Notes |
|---|------|---------|------|-------|--------|-----|--------|-------|
`;

/**
 * YYYY-MM-DD, `days` away from today (negative = past).
 * Anchored at local midnight so the cooldown day maths (ceil against local
 * midnight today) lands on an exact day count.
 */
function isoDaysFromNow(days) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

/**
 * Seeded burn list covering all three cooldown states:
 * deep cooldown (>30d), warming up (1-30d) and reapply-window open.
 */
function burnListTsv() {
  const header = 'company\trejection_date\trole\treason\tearliest_reapply';
  const rows = [
    ['DeepL', isoDaysFromNow(-45), 'ML Engineer', 'Position filled', isoDaysFromNow(45)],
    ['Zepto', isoDaysFromNow(-10), 'Computer Vision Engineer', 'Strong match', isoDaysFromNow(10)],
    ['Adidas', isoDaysFromNow(-90), 'Data Engineer', 'No reply', isoDaysFromNow(-5)],
  ];
  return [header, ...rows.map((r) => r.join('\t'))].join('\n') + '\n';
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

/**
 * Build the sandbox from the current repo state.
 * Safe to call repeatedly — it wipes and re-seeds the sandbox root.
 */
export function prepareSandbox() {
  fs.rmSync(SANDBOX_ROOT, { recursive: true, force: true });

  for (const dir of ['data', 'config', 'output', 'reports', 'dashboard/server', 'scripts/lib', '.pristine']) {
    ensureDir(path.join(SANDBOX_ROOT, dir));
  }

  // The API copy must live INSIDE the sandbox — its __dirname is what makes
  // PROJECT_ROOT point at the sandbox instead of the real repo.
  fs.copyFileSync(
    path.join(DASHBOARD_DIR, 'server/api.mjs'),
    path.join(SANDBOX_ROOT, 'dashboard/server/api.mjs'),
  );

  // api.mjs imports the shared tracker modules via ../../scripts/lib/…; copy
  // the same modules into the sandbox so the server under test is identical.
  for (const file of ['tracker-rules.mjs', 'tracker-store.mjs']) {
    fs.copyFileSync(
      path.join(PROJECT_ROOT, 'scripts', 'lib', file),
      path.join(SANDBOX_ROOT, 'scripts', 'lib', file),
    );
  }

  // express + cors are installed in dashboard/node_modules — link, don't copy.
  const nodeModules = path.join(DASHBOARD_DIR, 'node_modules');
  if (fs.existsSync(nodeModules)) {
    fs.symlinkSync(nodeModules, path.join(SANDBOX_ROOT, 'dashboard/node_modules'), 'dir');
  }

  // Seed data.
  for (const file of SEEDED_DATA_FILES) {
    const src = path.join(PROJECT_ROOT, 'data', file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(SANDBOX_ROOT, 'data', file));
    }
  }
  const tracker = path.join(SANDBOX_ROOT, 'data/applications.md');
  if (!fs.existsSync(tracker)) {
    fs.writeFileSync(tracker, EMPTY_TRACKER, 'utf8');
  }

  // Pristine snapshot — used to reset the tracker between mutating tests.
  fs.copyFileSync(tracker, path.join(SANDBOX_ROOT, '.pristine/applications.md'));

  // Profile (drives the ProfileCard on the overview tab).
  const profile = path.join(PROJECT_ROOT, 'config/profile.yml');
  if (fs.existsSync(profile)) {
    fs.copyFileSync(profile, path.join(SANDBOX_ROOT, 'config/profile.yml'));
  }

  // Burn list with one entry per cooldown state.
  fs.writeFileSync(path.join(SANDBOX_ROOT, 'data/burn-list.tsv'), burnListTsv(), 'utf8');

  return SANDBOX_ROOT;
}

/** Restore the pristine tracker so mutating tests stay independent. */
export function resetSandbox() {
  const pristine = path.join(SANDBOX_ROOT, '.pristine/applications.md');
  const tracker = path.join(SANDBOX_ROOT, 'data/applications.md');
  if (!fs.existsSync(pristine)) {
    throw new Error(`Sandbox not prepared — missing ${pristine}`);
  }
  fs.copyFileSync(pristine, tracker);
  return tracker;
}

function status() {
  const dataDir = path.join(SANDBOX_ROOT, 'data');
  if (!fs.existsSync(dataDir)) {
    console.log('sandbox: NOT PREPARED');
    return;
  }
  console.log(`sandbox root: ${SANDBOX_ROOT}`);
  for (const file of fs.readdirSync(dataDir).sort()) {
    const size = fs.statSync(path.join(dataDir, file)).size;
    console.log(`  data/${file} (${size} bytes)`);
  }
}

const command = process.argv[2] || 'prepare';
if (command === 'prepare') {
  console.log(`sandbox prepared at ${prepareSandbox()}`);
} else if (command === 'reset') {
  console.log(`tracker reset: ${resetSandbox()}`);
} else if (command === 'status') {
  status();
} else {
  console.error(`unknown command: ${command}`);
  process.exit(1);
}
