/**
 * workflow.mjs — the safe slice of workflow-orchestrator exposed by the API.
 *
 * `record` and `pdf` are deliberately absent: they need agent-written prose and
 * produce application artefacts. Dry-run is a property of a run's manifest, set
 * at init; later phases inherit it, so the API only forwards the flag to init.
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { PROJECT_ROOT } from './paths.mjs';

/** Phases that cannot write tracker TSVs or render PDFs. */
export const WORKFLOW_PHASES = [
  'init', 'preflight', 'scan', 'triage', 'liveness', 'readiness', 'status', 'finalize',
];

// runDirFor() joins this straight onto data/workflow-runs — no separators, no dots.
const RUN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SCRIPT = path.join(PROJECT_ROOT, 'scripts', 'workflow-orchestrator.mjs');
const TIMEOUT_MS = 15 * 60 * 1000;
const MAX_OUTPUT = 8000;

function workflowError(code, message, hint) {
  const err = new Error(message);
  err.code = code;
  err.hint = hint;
  return err;
}

/** Validate and normalise the request body. Dry-run defaults to ON. */
export function validateWorkflowRequest(body) {
  const phase = String(body?.phase || '').trim();
  if (!WORKFLOW_PHASES.includes(phase)) {
    throw workflowError(
      'UNKNOWN_WORKFLOW_PHASE',
      `Unknown workflow phase: ${phase || '(empty)'}.`,
      `Choose one of: ${WORKFLOW_PHASES.join(', ')}.`,
    );
  }

  const runId = String(body?.runId || '').trim();
  if (!RUN_ID_RE.test(runId) && !(phase === 'init' && !runId)) {
    throw workflowError(
      'INVALID_RUN_ID',
      runId ? 'Run IDs may only use letters, numbers, dashes and underscores.' : 'A run ID is required for this phase.',
      'init can leave the run ID blank to auto-generate one; every other phase needs an existing run ID.',
    );
  }

  return { phase, runId, dryRun: body?.dryRun !== false };
}

/** Build the exact CLI arguments for the orchestrator. */
export function buildWorkflowArgs({ phase, runId, dryRun }) {
  if (phase === 'init') {
    const args = [phase];
    if (runId) args.push(`--run-id=${runId}`);
    if (dryRun) args.push('--dry-run');
    return args;
  }
  return [phase, `--run=${runId}`];
}

export function extractRunId(output) {
  const match = String(output || '').match(/Run directory: .*[\\/]workflow-runs[\\/]([^\s]+)/m);
  return match ? match[1] : '';
}

/**
 * Run one phase as a child process. Cancellation kills the child; the runner
 * marks the job cancelled when it sees ctx.cancelled.
 */
export function runWorkflow(request, ctx) {
  const args = buildWorkflowArgs(request);
  ctx.progress(0, 1, `Running ${request.phase}`);

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      cwd: PROJECT_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';

    const collect = (chunk) => {
      const text = String(chunk);
      output = (output + text).slice(-MAX_OUTPUT);
      for (const line of text.split('\n').filter(Boolean).slice(-3)) {
        ctx.log('info', line.trim().slice(0, 400));
      }
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);

    const killer = setInterval(() => {
      if (ctx.cancelled && !child.killed) child.kill('SIGTERM');
    }, 500);
    const timer = setTimeout(() => {
      if (!child.killed) child.kill('SIGTERM');
    }, TIMEOUT_MS);
    const cleanup = () => {
      clearInterval(killer);
      clearTimeout(timer);
    };

    child.on('error', (err) => {
      cleanup();
      reject(err);
    });
    child.on('close', (code, signal) => {
      cleanup();
      const tail = output.trim().slice(-4000);
      const result = {
        phase: request.phase,
        runId: request.runId || extractRunId(output),
        exitCode: code,
        signal: signal || '',
        output: tail,
      };
      if (ctx.cancelled) {
        resolve(result);
        return;
      }
      if (code !== 0) {
        const err = new Error(`Workflow ${request.phase} exited with code ${code}.`);
        err.code = 'WORKFLOW_FAILED';
        err.hint = 'Open the job log for the orchestrator output, then reproduce the phase in a terminal.';
        err.details = { output: tail };
        reject(err);
        return;
      }
      ctx.progress(1, 1, 'Done');
      resolve(result);
    });
  });
}
