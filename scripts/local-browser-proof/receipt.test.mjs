import assert from 'node:assert/strict';
import test from 'node:test';
import { complete } from './receipt.mjs';

const evidence = {
  status: 'passed',
  isolated: true,
  captureVerified: true,
  fixtureRetired: true,
  discarded: true,
};

test('only complete proof with confirmed disposal passes', () => {
  assert.equal(complete(evidence), true);
  for (const key of Object.keys(evidence)) {
    assert.equal(complete({ ...evidence, [key]: undefined }), false, key);
  }
  assert.equal(complete({ ...evidence, status: 'cancelled' }), false);
  assert.equal(complete({ ...evidence, status: 'application-failure' }), false);
  assert.equal(complete({ ...evidence, status: 'backend-failure' }), false);
});
