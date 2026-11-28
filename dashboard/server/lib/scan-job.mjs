/**
 * scan-job.mjs — the portal scan as a dashboard job.
 *
 * The old route spawned scan.mjs fire-and-forget. Running it through the job
 * queue gives it progress, logs, cancellation and a status that survives an
 * API restart. The scan itself is unchanged; only its lifecycle is owned here.
 */

import { execFile } from 'node:child_process';
import path from 'node:path';
import { PROJECT_ROOT } from './paths.mjs';
import { logEvent } from './log.mjs';

const SCRIPT = path.join(PROJECT_ROOT, 'scripts', 'scan.mjs');
const TIMEOUT_MS = 10 * 60 * 1000;

/** Pull the summary numbers out of the scanner's stdout for the job monitor. */
export function parseScanSummary(output) {
  const text = String(output || '');
  const number = (label) => {
    const match = text.match(new RegExp(`${label}:\\s*(\\d+)`));
    return match ? Number(match[1]) : null;
  };
  return {
    companies: number('Companies scanned'),
    rolesSeen: number('Roles seen'),
    newRoles: number('New matching roles'),
    errors: number('Errors'),
  };
}

export function runScanJob(ctx, requestId) {
  const started = Date.now();
  ctx.progress(0, 1, 'Scanning career pages');

  return new Promise((resolve, reject) => {
    const child = execFile(
      process.execPath,
      [SCRIPT],
      { cwd: PROJECT_ROOT, timeout: TIMEOUT_MS, maxBuffer: 12 * 1024 * 1024 },
      (err, stdout, stderr) => {
        clearInterval(killer);
        const output = `${String(stdout || '')}${String(stderr || '')}`;
        const summary = parseScanSummary(output);
        const result = {
          requestId,
          ...summary,
          exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          output: output.trim().slice(-4000),
        };
        const status = ctx.cancelled ? 'cancelled' : err ? 'failed' : 'finished';
        logEvent(err && !ctx.cancelled ? 'error' : 'info', `scan.${status}`, `Portal scan ${status}.`, {
          requestId,
          jobId: ctx.requestId,
          durationMs: Date.now() - started,
          ...summary,
          output: output.split('\n').filter(Boolean).slice(-5).join(' '),
        });
        if (ctx.cancelled) {
          resolve(result);
          return;
        }
        if (err) {
          const error = new Error(`Portal scan exited with code ${result.exitCode}.`);
          error.code = 'SCAN_FAILED';
          error.hint = 'Read the job log for the scan output, then reproduce with `npm run scan`.';
          error.details = { output: result.output };
          reject(error);
          return;
        }
        ctx.progress(1, 1, 'Done');
        resolve(result);
      },
    );
    const killer = setInterval(() => {
      if (ctx.cancelled && !child.killed) child.kill('SIGTERM');
    }, 500);
  });
}
