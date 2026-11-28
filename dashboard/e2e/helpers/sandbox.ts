import fs from 'node:fs';
import path from 'node:path';

/**
 * Absolute path of the throwaway sandbox the E2E API server runs from.
 * Must match the value used by e2e/scripts/sandbox.mjs.
 */
export const SANDBOX_ROOT =
  process.env.E2E_SANDBOX_ROOT || '/tmp/opencode/jobtrackr-e2e';

/** The API the dashboard talks to (matches playwright.config.ts / BASE_URL). */
export const API_BASE = process.env.E2E_API_BASE || 'http://127.0.0.1:3102';

/**
 * Restore the pristine tracker snapshot so mutating tests never leak state
 * into the next test. Cheap, synchronous and safe to call per test.
 */
export function resetSandboxTracker(): void {
  const pristine = path.join(SANDBOX_ROOT, '.pristine/applications.md');
  const tracker = path.join(SANDBOX_ROOT, 'data/applications.md');
  if (!fs.existsSync(pristine)) {
    throw new Error(
      `Sandbox not prepared (missing ${pristine}). Run "node e2e/scripts/sandbox.mjs prepare".`,
    );
  }
  fs.copyFileSync(pristine, tracker);
}

/**
 * Append a raw tracker row to the sandbox tracker.
 *
 * Used to model a hand-edited applications.md — e.g. a status outside the
 * canonical set — which the dashboard has to survive.
 */
export function appendTrackerRow(row: string): void {
  const tracker = path.join(SANDBOX_ROOT, 'data/applications.md');
  const content = fs.readFileSync(tracker, 'utf8');
  fs.writeFileSync(tracker, `${content.trimEnd()}\n${row}\n`, 'utf8');
}

/** Raw application rows as served by GET /api/applications. */
export interface RawApplication {
  id: string;
  date: string;
  company: string;
  role: string;
  score: string;
  status: string;
  pdf: string;
  report: string;
  notes: string;
  job_url: string;
}

/** Read the tracker through the API (what the browser actually sees). */
export async function fetchApplications(): Promise<RawApplication[]> {
  const res = await fetch(`${API_BASE}/api/applications`);
  if (!res.ok) throw new Error(`GET /api/applications → ${res.status}`);
  const body = (await res.json()) as { applications?: RawApplication[] };
  return body.applications ?? [];
}

/** Read one row by company name (helper for assertions after a write). */
export async function findApplicationByCompany(
  company: string,
): Promise<RawApplication | undefined> {
  const apps = await fetchApplications();
  return apps.find((a) => a.company === company);
}
