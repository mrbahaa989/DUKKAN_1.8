import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { isNextDeviceSequence } = require('../src/domain/sync-sequence.cjs');

test('device sync accepts only the next contiguous sequence', () => {
  assert.equal(isNextDeviceSequence(0, 1), true);
  assert.equal(isNextDeviceSequence(41, 42), true);
  assert.equal(isNextDeviceSequence(41, 43), false);
  assert.equal(isNextDeviceSequence(41, 41), false);
  assert.equal(isNextDeviceSequence(41, 40), false);
  assert.equal(isNextDeviceSequence(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1), false);
});
