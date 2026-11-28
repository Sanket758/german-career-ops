import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WORKFLOW_PHASES,
  buildWorkflowArgs,
  extractRunId,
  validateWorkflowRequest,
} from '../lib/workflow.mjs';

test('the exposed phases exclude the ones that write TSVs or render PDFs', () => {
  assert.deepEqual(WORKFLOW_PHASES, [
    'init', 'preflight', 'scan', 'triage', 'liveness', 'readiness', 'status', 'finalize',
  ]);
  for (const phase of ['record', 'pdf', 'prescore', 'sh', '']) {
    assert.throws(() => validateWorkflowRequest({ phase }), { code: 'UNKNOWN_WORKFLOW_PHASE' });
  }
});

test('dry-run defaults to on and is only forwarded to init', () => {
  assert.deepEqual(validateWorkflowRequest({ phase: 'init' }), {
    phase: 'init', runId: '', dryRun: true,
  });
  assert.deepEqual(buildWorkflowArgs(validateWorkflowRequest({ phase: 'init' })), [
    'init', '--dry-run',
  ]);
  assert.deepEqual(buildWorkflowArgs(validateWorkflowRequest({ phase: 'init', runId: 'run-1', dryRun: false })), [
    'init', '--run-id=run-1',
  ]);
  assert.deepEqual(buildWorkflowArgs(validateWorkflowRequest({ phase: 'status', runId: 'run-1' })), [
    'status', '--run=run-1',
  ]);
});

test('a run id is required for every phase except init and must be path-safe', () => {
  assert.throws(() => validateWorkflowRequest({ phase: 'status' }), { code: 'INVALID_RUN_ID' });
  for (const runId of ['../outside', 'a/b', 'a b', '.', '-bad']) {
    assert.throws(() => validateWorkflowRequest({ phase: 'triage', runId }), { code: 'INVALID_RUN_ID' });
  }
  assert.equal(validateWorkflowRequest({ phase: 'triage', runId: '2026_11-28a' }).runId, '2026_11-28a');
});

test('the auto-generated run id is read from the orchestrator output', () => {
  const output = '[x] init\nRun directory: /home/u/proj/data/workflow-runs/20261128-220000\n';
  assert.equal(extractRunId(output), '20261128-220000');
  assert.equal(extractRunId('no run here'), '');
});
