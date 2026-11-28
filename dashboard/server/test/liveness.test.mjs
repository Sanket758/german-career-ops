import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyLiveness } from '../../../scripts/liveness-core.mjs';

test('404 and 410 are hard evidence that a posting is gone', () => {
  assert.equal(classifyLiveness({ status: 404 }).result, 'expired');
  assert.equal(classifyLiveness({ status: 410 }).result, 'expired');
});

test('a visible apply control proves the posting is active', () => {
  const result = classifyLiveness({
    status: 200,
    bodyText: 'About the role. We build autonomous systems. '.repeat(20),
    applyControls: ['Apply now'],
  });
  assert.equal(result.result, 'active');
});

test('an explicit closed phrase wins over page content', () => {
  const result = classifyLiveness({
    status: 200,
    bodyText: 'This job is no longer available. Browse other roles.',
    applyControls: ['Apply now'],
  });
  assert.equal(result.result, 'expired');
});

test('a page with no apply control is uncertain, never expired', () => {
  const result = classifyLiveness({
    status: 200,
    bodyText: 'About us. Our team builds things. '.repeat(20),
    applyControls: [],
  });
  assert.equal(result.result, 'uncertain');
});
