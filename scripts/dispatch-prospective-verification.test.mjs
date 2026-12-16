import assert from 'node:assert/strict';
import test from 'node:test';
import { dispatchProspectiveVerification } from './dispatch-prospective-verification.mjs';

const request = {
  pullRequest: 15,
  head: 'a'.repeat(40),
  base: 'b'.repeat(40),
  revision: 'c'.repeat(40),
  tree: 'd'.repeat(40),
  context: 'e'.repeat(64),
};
const workflow = {
  repositoryId: 123,
  workflowId: 456,
  path: '.github/workflows/prospective-verification.yml',
  ref: 'refs/heads/merge-queue-rehearsal',
  revision: 'f'.repeat(40),
};
const queueRef =
  'refs/heads/gh-readonly-queue/merge-queue-rehearsal/pr-15-example';
const live = { ...request, pullRequests: [15], queueRef };

function setup(overrides = {}) {
  const claimed = new Map();
  const transport = {
    readWorkflow: async () => ({ ...workflow, provenance: 'verified' }),
    readQueue: async () => live,
    enqueueIfCurrent: async entry => {
      if (claimed.has(entry.key)) return 'duplicate';
      claimed.set(entry.key, entry);
      return 'requested';
    },
    ...overrides,
  };
  const dispatch = (changes = {}) =>
    dispatchProspectiveVerification({
      request,
      workflow,
      queueRef,
      transport,
      ...changes,
    });
  return { dispatch, claimed };
}

test('concurrent requests for the exact queue candidate claim one verification', async () => {
  const { dispatch, claimed } = setup();
  const results = await Promise.all([dispatch(), dispatch()]);
  assert.deepEqual(results.map(result => result.status).sort(), [
    'duplicate',
    'requested',
  ]);
  assert.equal(claimed.size, 1);
  assert.deepEqual(claimed.values().next().value.request, request);
});

test('context drift requests a distinct verification', async () => {
  const { dispatch, claimed } = setup();
  const first = await dispatch();
  const second = await dispatch({
    request: { ...request, context: '1'.repeat(64) },
  });
  assert.equal(second.status, 'requested');
  assert.notEqual(first.key, second.key);
  assert.equal(claimed.size, 2);
});

for (const change of [
  { provenance: 'unverified' },
  { repositoryId: 333 },
  { workflowId: 333 },
  { path: '.github/workflows/other.yml' },
  { ref: 'refs/heads/unprotected' },
  { revision: '1'.repeat(40) },
]) {
  test(`an untrusted workflow identity with ${Object.keys(change)[0]} drift cannot enqueue`, async () => {
    const { dispatch, claimed } = setup({
      readWorkflow: async () => ({
        ...workflow,
        provenance: 'verified',
        ...change,
      }),
    });
    assert.deepEqual(await dispatch(), {
      status: 'blocked',
      reason: 'unverified-workflow',
    });
    assert.equal(claimed.size, 0);
  });
}

for (const change of [
  {
    queueRef:
      'refs/heads/gh-readonly-queue/merge-queue-rehearsal/pr-16-example',
  },
  { base: '1'.repeat(40) },
  { head: '1'.repeat(40) },
  { revision: '1'.repeat(40) },
  { tree: '1'.repeat(40) },
  { pullRequests: [15, 16] },
]) {
  test(`changing live queue ${Object.keys(change)[0]} blocks the request`, async () => {
    const { dispatch, claimed } = setup({
      readQueue: async () => ({ ...live, ...change }),
    });
    assert.deepEqual(await dispatch(), {
      status: 'blocked',
      reason: 'queue-candidate-changed',
    });
    assert.equal(claimed.size, 0);
  });
}

test('a queue change between observation and durable claim blocks dispatch', async () => {
  const { dispatch } = setup({ enqueueIfCurrent: async () => 'stale' });
  assert.deepEqual(await dispatch(), {
    status: 'blocked',
    reason: 'queue-or-workflow-changed',
  });
});

test('unavailable trust source fails closed', async () => {
  const { dispatch, claimed } = setup({
    readWorkflow: async () => {
      throw new Error('Transport unavailable');
    },
  });
  assert.deepEqual(await dispatch(), {
    status: 'blocked',
    reason: 'verification-dispatch-unavailable',
  });
  assert.equal(claimed.size, 0);
});
