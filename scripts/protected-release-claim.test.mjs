import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { appendEvidence } from './trusted-evidence-proof.mjs';
import * as release from './protected-release-claim.mjs';

const now = Date.parse('2026-12-28T12:05:00Z');
function fixture(overrides = {}) {
  const approval = {
    requestKind: 'automatic',
    repository: 'groupi-app/groupi',
    repositoryId: 123,
    workflowId: 42,
    controllerRef: 'refs/heads/main',
    controller: 'a'.repeat(40),
    ref: 'refs/heads/test',
    revision: 'b'.repeat(40),
    tree: 'c'.repeat(40),
    configuration: { web: 'd'.repeat(40), backend: 'e'.repeat(40) },
    projectId: 'prj_Example',
    alias: 'test.groupi.gg',
    backendId: 'zany-rooster-824',
    runId: 12,
    runAttempt: 1,
    policy: 'f'.repeat(40),
    tests: '1'.repeat(40),
    pullRequest: 582,
    approvalId: 99,
    ownerId: 88,
    approvedAt: now - 310000,
    expiresAt: now + 1000,
    qualificationDigest: '2'.repeat(64),
    ...overrides,
  };
  const manifestDigest = createHash('sha256')
    .update(JSON.stringify(approval))
    .digest('hex');
  const {
    repositoryId,
    workflowId,
    runId,
    runAttempt,
    revision: source,
    policy,
    tests,
  } = approval;
  const records = appendEvidence([], {
    repositoryId,
    workflowId,
    runId,
    runAttempt,
    source,
    policy,
    tests,
    observedAt: '2026-12-28T12:00:00Z',
    manifestDigest,
  });
  return {
    approval,
    records,
    checkpoint: records[0].digest,
    now,
    verifiedQualificationDigest: '2'.repeat(64),
  };
}

test('only the independently approved release matches the checkpoint', () => {
  const evidence = fixture();
  assert.equal(
    release.verifyReleaseEvidence(evidence).revision,
    evidence.approval.revision
  );
  for (const [key, value] of Object.entries(evidence.approval)) {
    const approval = {
      ...evidence.approval,
      [key]: typeof value === 'number' ? value + 1 : '3'.repeat(40),
    };
    assert.throws(
      () => release.verifyReleaseEvidence({ ...evidence, approval }),
      /release evidence/
    );
  }
  assert.throws(
    () => release.verifyReleaseEvidence({ ...evidence, checkpoint: null }),
    /checkpoint/
  );
});

test('the controller must independently verify the approved qualification report', () => {
  for (const verifiedQualificationDigest of [undefined, '3'.repeat(64)]) {
    assert.throws(
      () =>
        release.verifyReleaseEvidence({
          ...fixture(),
          verifiedQualificationDigest,
        }),
      /release evidence/
    );
  }
});

const posix = { skip: process.platform === 'win32' };
test(
  'approval expiring during persistence never reaches the writer',
  posix,
  async t => {
    const directory = await mkdtemp(join(tmpdir(), 'groupi-release-'));
    t.after(() => rm(directory, { force: true, recursive: true }));
    const times = [now, now + 1000];
    await assert.rejects(
      release.rehearseReleaseClaim(
        directory,
        fixture,
        () => times.shift(),
        () => assert.fail('writer invoked')
      ),
      /release evidence/
    );
  }
);
test(
  'ambiguous writes and runner loss retain the lease for owner reconciliation',
  posix,
  async t => {
    for (const outcome of [
      undefined,
      { status: 'owner-review' },
      { status: 'pending' },
      new Error('lost'),
    ]) {
      const run = await ledger(t);
      const result = run(fixture(), () => {
        if (outcome instanceof Error) throw outcome;
        return outcome;
      });
      if (outcome instanceof Error) await assert.rejects(result, /lost/);
      else await result;
      await assert.rejects(
        run(
          fixture({ revision: '8'.repeat(40), runId: 14, approvalId: 102 }),
          () => ({ status: 'verified' })
        ),
        /held/
      );
    }
  }
);

async function ledger(t) {
  const directory = await mkdtemp(join(tmpdir(), 'groupi-release-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  return (evidence, action) =>
    release.rehearseReleaseClaim(
      directory,
      () => evidence,
      () => now,
      action
    );
}

test(
  'competing writers and restarted runners cannot reuse a revision, approval or run',
  posix,
  async t => {
    const run = await ledger(t);
    const next = { revision: '9'.repeat(40), runId: 13, approvalId: 100 };
    const verified = () => ({ status: 'verified' });
    const outcome = await run(fixture(), async approval => {
      assert.equal(approval.revision, 'b'.repeat(40));
      await assert.rejects(run(fixture(next), verified), /held/);
      return verified();
    });
    assert.equal(outcome.status, 'verified');
    for (const override of [
      { revision: 'b'.repeat(40) },
      { approvalId: 99 },
      { runId: 12, runAttempt: 2 },
    ]) {
      await assert.rejects(
        run(fixture({ ...next, ...override }), verified),
        /replay/
      );
    }
    assert.equal((await run(fixture(next), verified)).status, 'verified');
  }
);

test('a matching digest cannot excuse stale, incomplete or misdirected approvals', () => {
  for (const overrides of [
    { expiresAt: now },
    { approvedAt: now + 1 },
    { approvedAt: now - 3600000 },
    { controllerRef: 'refs/heads/test' },
    { controller: undefined },
    { ownerId: null },
    { backendId: 'production' },
    { alias: 'groupi.gg' },
    { projectId: '' },
    { ref: 'refs/heads/main' },
    { tree: '0'.repeat(40) },
    { configuration: {} },
    { approvalId: 0 },
    { qualificationDigest: undefined },
    { unreviewed: 'extra' },
  ])
    assert.throws(
      () => release.verifyReleaseEvidence(fixture(overrides)),
      /release evidence/
    );
  const evidence = fixture();
  for (const time of [undefined, NaN, now - 400000, now + 1000])
    assert.throws(
      () => release.verifyReleaseEvidence({ ...evidence, now: time }),
      /release evidence/
    );
  const records = appendEvidence([], {
    ...evidence.records[0].observation,
    runAttempt: 2,
  });
  assert.throws(
    () =>
      release.verifyReleaseEvidence({
        ...evidence,
        records,
        checkpoint: records[0].digest,
      }),
    /release evidence/
  );
});
