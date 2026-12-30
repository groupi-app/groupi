import { createStagingRolloutAdapter } from './staging-rollout-adapter.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { stagingGitHubLedger } from './staging-github-ledger.mjs';
import { fixture, repository, now } from './staging-github-ledger.fixture.mjs';

const revision = 'b'.repeat(40);
function controller(transport, options = {}) {
  return stagingGitHubLedger({
    transport,
    projectId: 'prj_Example',
    clock: () => now,
    currentTest: async () => revision,
    readEvidence: async () => fixture(),
    verifyExclusiveWriters: async () => true,
    ...options,
  });
}
function run(ledger, action, sha = revision) {
  return ledger.withExclusiveRollout(async () => {
    if (!(await ledger.claim(sha, { kind: 'automatic' })))
      return { status: 'duplicate' };
    return action();
  });
}
test('two runners racing the same head admit only one writer and retain its interrupted claim', async () => {
  const transport = repository();
  let attempts = 0;
  const write = async () => {
    attempts++;
    throw new Error('runner lost');
  };
  const results = await Promise.allSettled([
    run(controller(transport), write),
    run(controller(transport), write),
  ]);
  assert.equal(
    results.filter(result => result.status === 'rejected').length,
    2
  );
  assert.equal(attempts, 1);
  assert.deepEqual(transport.history(), [
    {
      revision,
      requestKind: 'automatic',
      approvalId: 99,
      runId: 12,
      runAttempt: 1,
      checkpoint: fixture().checkpoint,
      status: 'held',
    },
  ]);
  await assert.rejects(run(controller(transport), write), /held/);
});

const pair = {
  kind: 'automatic',
  web: {
    deploymentId: 'dpl_123',
    projectId: 'prj_Example',
    commit: revision,
    fingerprint: 'c'.repeat(40),
    extra: 'private',
  },
  backend: {
    deploymentId: 'zany-rooster-824',
    commit: 'd'.repeat(40),
    fingerprint: 'e'.repeat(40),
  },
  smokeEvidence: 'private',
};
test('verified publication retains only paired identities and consumes each replay key independently', async () => {
  const transport = repository();
  const ledger = controller(transport);
  await run(ledger, async () => {
    assert.equal(await ledger.publish(revision, pair), true);
    return { status: 'verified' };
  });
  const [entry] = transport.history();
  assert.equal(entry.status, 'verified');
  assert.deepEqual(entry.pair, {
    web: {
      deploymentId: 'dpl_123',
      commit: revision,
      fingerprint: 'c'.repeat(40),
    },
    backend: pair.backend,
  });
  assert.doesNotMatch(JSON.stringify(entry), /private|prj_|ownerId/);
  const next = { revision: '7'.repeat(40), approvalId: 100, runId: 13 };
  for (const change of [
    { revision },
    { approvalId: 99 },
    { runId: 12, runAttempt: 2 },
    {},
  ]) {
    const approval = { ...next, ...change };
    const other = controller(transport, {
      readEvidence: () => fixture(approval),
      currentTest: () => approval.revision,
    });
    const outcome = await run(
      other,
      () => ({ status: 'recovered', recovery: pair }),
      approval.revision
    );
    assert.equal(
      outcome.status,
      Object.keys(change).length ? 'duplicate' : 'recovered'
    );
  }
  assert.equal(transport.history().length, 2);
  assert.equal(transport.history()[1].status, 'recovered');
});
test('admission checks target, protected head, freshness and exclusive writers on both sides of the CAS', async () => {
  for (const options of [
    { projectId: 'prj_Other' },
    { readEvidence: () => ({ ...fixture(), checkpoint: '0'.repeat(64) }) },
    { currentTest: () => null },
    { verifyExclusiveWriters: () => false },
    { clock: () => now + 1000 },
    { clock: sequence(now, now + 1000) },
    { verifyExclusiveWriters: sequence(true, false) },
    { currentTest: sequence(revision, null) },
  ]) {
    const transport = repository();
    let admitted = false;
    await assert.rejects(
      run(controller(transport, options), () => {
        admitted = true;
      })
    );
    assert.equal(admitted, false);
    if (transport.history().length)
      assert.equal(transport.history()[0].status, 'held');
  }
});
function sequence(first, second) {
  let calls = 0;
  return () => (calls++ ? second : first);
}
test('lost claim acknowledgement stops the caller and blocks later runners', async () => {
  const transport = repository();
  const write = transport.createCommitOnBranch;
  transport.createCommitOnBranch = async input => {
    await write(input);
    throw new Error('private');
  };
  await assert.rejects(
    run(controller(transport), () => assert.fail()),
    /^Error: Unconfirmed ledger update$/
  );
  await assert.rejects(
    run(controller(transport), () => assert.fail()),
    /held/
  );
});
test('only independently verified owner reconciliation at the held head can clear uncertainty', async () => {
  const transport = repository();
  await run(controller(transport), () => ({ status: 'owner-review' }));
  const { oid } = await transport.readHead();
  const verifyOwnerReconciliation = async binding =>
    binding.head === oid && binding.claim.approvalId === 99 ? pair : null;
  const owner = controller(transport, { verifyOwnerReconciliation });
  await assert.rejects(owner.reconcile('a'.repeat(40)), /held/);
  await assert.rejects(
    controller(transport, { verifyOwnerReconciliation: () => false }).reconcile(
      oid
    )
  );
  assert.equal(transport.history()[0].status, 'held');
  await owner.reconcile(oid);
  assert.equal(transport.history()[0].status, 'reconciled');
  assert.equal(
    (await run(controller(transport), () => assert.fail())).status,
    'duplicate'
  );
  await assert.rejects(owner.reconcile(oid), /held/);
});
test('rejects malformed or ambiguous public history before appending', async () => {
  const transport = repository();
  await run(controller(transport), () => ({ status: 'owner-review' }));
  const [held] = transport.history();
  for (const history of [
    [{}],
    [held, held],
    [{ ...held, status: 'verified' }],
    [{ ...held, extra: 'private' }],
    [{ ...held, status: 'unknown' }],
  ]) {
    const broken = {
      ...transport,
      readHead: async () => ({
        oid: '1'.repeat(40),
        contents: JSON.stringify(history),
      }),
    };
    await assert.rejects(
      run(controller(broken), () => assert.fail()),
      /unavailable/
    );
  }
});

test('the rollout adapter stages a pair under one claim and rechecks current test before completion', async () => {
  const transport = repository();
  const ledger = controller(transport, { currentTest: sequenceHead });
  let current = revision;
  function sequenceHead() {
    return current;
  }
  const request = { kind: 'automatic', revision };
  const adapter = createStagingRolloutAdapter({
    projectId: 'prj_Example',
    ledger,
    authorizedPush: request,
    verifyMerge: async () => true,
    currentTest: sequenceHead,
    provider: {
      verifyExclusiveWriters: async () => true,
      readAlias: async () => pair.web.deploymentId,
      verifyPairIdentity: async () => true,
    },
  });
  await assert.rejects(
    adapter.withExclusiveRollout(async () => {
      assert.equal(await adapter.claim(request), true);
      assert.equal(await adapter.publishIfCurrent(request, pair), true);
      assert.equal(transport.history()[0].status, 'held');
      current = '7'.repeat(40);
      return { status: 'verified' };
    }),
    /control unavailable/
  );
  assert.equal(transport.history()[0].status, 'held');
});
test('a nominal success without an admitted claim cannot report a verified release', async () => {
  const ledger = controller(repository());
  await assert.rejects(
    ledger.withExclusiveRollout(() => ({ status: 'verified' })),
    /claim/
  );
});

test('monitor state is sanitized before writes and blocks releases until resolved', async () => {
  const { read, commit } = await import('./staging-github-ledger.mjs');
  const transport = repository();
  await run(controller(transport), () => ({
    status: 'recovered',
    recovery: pair,
  }));
  const state = await read(transport);
  const report = {
    status: 'unhealthy',
    evidence: 12,
    attempts: ['configuration-drift'],
    advancesQualification: false,
  };
  const generation = state.head;
  for (const invalid of [
    undefined,
    { ...report, private: 'secret' },
    { ...report, attempts: ['secret'] },
    { ...report, status: 'healthy' },
  ]) {
    state.history[0].monitor = {
      generation,
      status: 'complete',
      report: invalid,
    };
    await assert.rejects(commit(transport, state));
    assert.equal((await transport.readHead()).oid, generation);
  }
  const next = { revision: '7'.repeat(40), approvalId: 100, runId: 13 };
  const claim = kind => {
    const ledger = controller(transport, {
      currentTest: () => next.revision,
      readEvidence: () => fixture({ ...next, requestKind: kind }),
    });
    return ledger.withExclusiveRollout(() =>
      ledger.claim(next.revision, { kind })
    );
  };
  for (const status of ['pending', 'published', 'uncertain', 'complete']) {
    state.history[0].monitor = {
      generation,
      status,
      ...(['pending', 'uncertain'].includes(status) ? {} : { report }),
    };
    await commit(transport, state);
    await assert.rejects(claim('automatic'), /monitor/i);
    await assert.rejects(claim('manual'), /monitor/i);
    if (status !== 'complete')
      await assert.rejects(claim('corrective'), /monitor/i);
  }
  assert.equal(await claim('corrective'), true);
});

test('recovery cannot release the claim if retention lapses during terminal writer checks', async () => {
  const transport = repository();
  let retained = true;
  let recovering = false;
  const ledger = controller(transport, {
    verifyExclusiveWriters: async () => {
      if (recovering) retained = false;
      return true;
    },
  });
  const result = await ledger.withExclusiveRollout(
    async () => {
      await ledger.claim(revision, { kind: 'automatic' });
      recovering = true;
      return { status: 'recovered', recovery: pair };
    },
    () => retained
  );
  assert.equal(result.status, 'owner-review');
  assert.equal(transport.history()[0].status, 'held');
});
