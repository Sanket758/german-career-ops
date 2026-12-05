/**
 * paths.mjs — every filesystem location the dashboard reads or writes.
 *
 * Keeping these in one module makes the trust boundary explicit: the server
 * only reveals or serves files that resolve inside one of these roots.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');

export const DIR = {
  // Overridable so tests can add a report without touching the real corpus.
  reports: process.env.DASHBOARD_REPORTS_DIR || path.join(PROJECT_ROOT, 'reports'),
  output: path.join(PROJECT_ROOT, 'output'),
  jobDescriptions:
    process.env.DASHBOARD_JOB_DESCRIPTIONS_DIR || path.join(PROJECT_ROOT, 'data', 'job-descriptions'),
  dailyScans: process.env.DASHBOARD_DAILY_SCANS_DIR || path.join(PROJECT_ROOT, 'data', 'daily-scans'),
  data: path.join(PROJECT_ROOT, 'data'),
  config: path.join(PROJECT_ROOT, 'config'),
  scripts: path.join(PROJECT_ROOT, 'scripts'),
};

export const FILE = {
  // Overridable so tests and the E2E sandbox never touch the real tracker.
  applications: process.env.DASHBOARD_TRACKER_FILE || path.join(DIR.data, 'applications.md'),
  session: path.join(DIR.data, 'session-state.json'),
  profile: path.join(DIR.config, 'profile.yml'),
  scanHistory: path.join(DIR.data, 'scan-history.tsv'),
  burnList: path.join(DIR.data, 'burn-list.tsv'),
  pipeline: path.join(DIR.data, 'pipeline.md'),
};

/** The only directories the "reveal in file manager" action may open. */
export const REVEAL_ROOTS = [DIR.reports, DIR.output, DIR.jobDescriptions, DIR.dailyScans];

/**
 * Resolve a path and prove it sits inside one of the reveal roots.
 * @param {string} candidate
 * @returns {string|null} absolute path, or null when outside the roots
 */
export function withinRevealRoot(candidate) {
  if (!candidate) return null;
  const resolved = path.resolve(String(candidate));
  return REVEAL_ROOTS.some((root) => resolved === root || resolved.startsWith(root + path.sep))
    ? resolved
    : null;
}

/**
 * A relative path for display, anchored at the project root.
 * @param {string} absolutePath
 * @returns {string}
 */
export function relativeToProject(absolutePath) {
  if (!absolutePath) return '';
  const rel = path.relative(PROJECT_ROOT, String(absolutePath));
  return rel.startsWith('..') ? String(absolutePath) : rel;
}

/** @returns {boolean} */
export function isDirectory(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}
