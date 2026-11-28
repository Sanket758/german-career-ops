import assert from 'node:assert/strict';
import test from 'node:test';
import { newRequestId, redact } from '../lib/log.mjs';

test('request ids are unique and readable', () => {
  const a = newRequestId();
  const b = newRequestId();
  assert.match(a, /^req_[a-z0-9]+_[a-f0-9]{6}$/);
  assert.notEqual(a, b);
});

test('secret-looking fields are redacted before logging', () => {
  const safe = redact({
    token: 'super-secret',
    nested: { authorization: 'Bearer abc', api_key: 'k', normal: 'kept' },
    notes: 'do not log me as a secret',
  });
  assert.equal(safe.token, '[redacted]');
  assert.equal(safe.nested.authorization, '[redacted]');
  assert.equal(safe.nested.api_key, '[redacted]');
  assert.equal(safe.nested.normal, 'kept');
  assert.equal(safe.notes, 'do not log me as a secret');
});

test('errors are serialized with a short stack and message', () => {
  const safe = redact(new Error('tracker lock timed out'));
  assert.equal(safe.message, 'tracker lock timed out');
  assert.equal(safe.name, 'Error');
  assert.ok(safe.stack.split('\n').length <= 6);
});
