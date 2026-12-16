import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateProspectiveMerge } from './prospective-merge.mjs';

const candidate = {
  pullRequest: 15,
  head: 'a'.repeat(40),
  base: 'b'.repeat(40),
  revision: 'c'.repeat(40),
  tree: 'd'.repeat(40),
};
const clean = {
  tree: candidate.tree,
  revision: 'e'.repeat(40),
  status: 'clean',
  kind: 'staging',
  runAttempt: 1,
  observedAt: '2026-12-08T00:00:01Z',
  context: 'f'.repeat(64),
  exceptionsExpireAt: null,
  runId: 123,
};
const input = {
  candidate,
  live: { ...candidate, pullRequests: [15] },
  history: [clean],
  staging: {
    status: 'healthy',
    context: clean.context,
    provenance: 'verified',
    findings: [],
  },
  now: '2026-12-15T00:00:00Z',
};

test('a protected staging report can qualify an identical prospective source tree', () => {
  assert.deepEqual(evaluateProspectiveMerge(input), {
    status: 'verified',
    reason: 'equivalent-hosted-staging',
    runId: 123,
  });
});

test('a newer unrelated regression preserves eligible older staging evidence', () => {
  const finding = {
    tree: '1'.repeat(40),
    observedAt: '2026-12-14T00:00:00Z',
  };
  const staging = { ...input.staging, findings: [finding] };
  assert.equal(
    evaluateProspectiveMerge({ ...input, staging }).status,
    'verified'
  );
});

test('a shared vulnerability or matching adverse finding blocks the candidate', () => {
  for (const tree of [null, candidate.tree]) {
    const staging = {
      ...input.staging,
      findings: [{ tree, observedAt: '2026-12-14T00:00:00Z' }],
    };
    assert.equal(
      evaluateProspectiveMerge({ ...input, staging }).status,
      'blocked'
    );
  }
});

for (const field of ['head', 'base', 'revision', 'tree']) {
  test(`moving the live ${field} invalidates the queue observation`, () => {
    const live = { ...input.live, [field]: '1'.repeat(40) };
    assert.equal(
      evaluateProspectiveMerge({ ...input, live }).status,
      'blocked'
    );
  });
}

test('a multi-PR merge group cannot qualify', () => {
  const live = { ...input.live, pullRequests: [15, 16] };
  assert.equal(evaluateProspectiveMerge({ ...input, live }).status, 'blocked');
});

for (const report of [
  { observedAt: '2026-12-08T00:00:00Z' },
  { observedAt: '2026-12-16T00:00:00Z' },
  { exceptionsExpireAt: input.now },
  { kind: 'candidate' },
  { tree: '1'.repeat(40) },
  { context: '1'.repeat(64) },
  { runAttempt: 2 },
]) {
  test(`ineligible evidence requests fresh verification: ${JSON.stringify(report)}`, () => {
    const history = [{ ...clean, ...report }];
    assert.deepEqual(evaluateProspectiveMerge({ ...input, history }), {
      status: 'verification-required',
      reason: 'missing-or-stale-hosted-staging',
      verificationRequest: { ...candidate, context: clean.context },
    });
  });
}

test('a matching adverse staging report prevents older clean evidence from qualifying', () => {
  const history = [
    clean,
    {
      ...clean,
      runId: 456,
      status: 'reset',
      observedAt: '2026-12-14T00:00:00Z',
    },
  ];
  assert.equal(
    evaluateProspectiveMerge({ ...input, history }).status,
    'blocked'
  );
});

for (const state of [
  { status: 'unavailable' },
  { provenance: 'compromised' },
]) {
  test(`fresh matching evidence cannot override ${JSON.stringify(state)}`, () => {
    const staging = { ...input.staging, ...state };
    assert.equal(
      evaluateProspectiveMerge({ ...input, staging }).status,
      'blocked'
    );
  });
}
