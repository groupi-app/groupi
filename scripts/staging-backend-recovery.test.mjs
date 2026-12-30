import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assessBackendRelease,
  assessBackendFailure,
} from './staging-backend-recovery.mjs';
import {
  recoveryRelease,
  recoveryFailure,
} from './staging-backend-recovery.fixture.mjs';

const release = recoveryRelease();

test('routine function deployment requires previous deployable code', () => {
  assert.equal(assessBackendRelease(release).allowed, true);
  assert.deepEqual(
    assessBackendRelease({ ...release, previousCodeAvailable: false }),
    { allowed: false, blockers: ['prior-code-unavailable'] }
  );
});

const expansion = recoveryRelease({
  kind: 'expansion',
  recoveryDeadline: 101_000_001,
});

test('risky deployments hold for missing, wrong-target or expiring backup and insufficient quota', () => {
  assert.equal(assessBackendRelease(expansion).allowed, true);
  for (const recoveryPoint of [
    undefined,
    { ...expansion.recoveryPoint, database: false },
    { ...expansion.recoveryPoint, storage: undefined },
    { ...expansion.recoveryPoint, deploymentId: 'other' },
    { ...expansion.recoveryPoint, createdAt: 13_599_999 },
    { ...expansion.recoveryPoint, retainedUntil: 705_799_999 },
  ]) {
    assert.deepEqual(
      assessBackendRelease({ ...expansion, recoveryPoint }).blockers,
      ['recovery-point-unavailable']
    );
  }
  for (const quota of [
    { ...expansion.quota, verified: undefined },
    { ...expansion.quota, deploymentId: 'other' },
    { ...expansion.quota, availableBytes: 512 },
  ]) {
    assert.deepEqual(assessBackendRelease({ ...expansion, quota }).blockers, [
      'insufficient-recovery-quota',
    ]);
  }
});

test('all changes require reads and writes by both earlier clients', () => {
  for (const candidate of [release, expansion]) {
    for (const client of ['priorWeb', 'olderMobile']) {
      for (const operation of ['read', 'write']) {
        const proof = candidate.compatibility;
        const compatibility = {
          ...proof,
          [client]: { ...proof[client], [operation]: false },
        };
        assert.deepEqual(
          assessBackendRelease({ ...candidate, compatibility }).blockers,
          ['compatibility-unproven']
        );
      }
    }
  }
});

test('expansion requires proof for existing records and both deployed client generations', () => {
  for (const proof of ['existingRecords', 'olderMobile', 'priorWeb']) {
    assert.deepEqual(
      assessBackendRelease({
        ...expansion,
        compatibility: { ...expansion.compatibility, [proof]: false },
      }).blockers,
      ['compatibility-unproven']
    );
  }
});

test('migration preserves old clients and contract waits for client migration proof', () => {
  const migration = recoveryRelease({ kind: 'migration' });
  assert.equal(assessBackendRelease(migration).allowed, true);
  const stale = {
    ...migration,
    preWriteStartedAt: 0,
    recoveryPoint: {
      ...migration.recoveryPoint,
      createdAt: expansion.now - 300_001,
    },
  };
  assert.equal(assessBackendRelease(stale).allowed, false);
  for (const kind of ['migration', 'destructive']) {
    for (const recoveryPoint of [
      {
        ...migration.recoveryPoint,
        createdAt: migration.preWriteStartedAt - 1,
      },
      {
        ...migration.recoveryPoint,
        candidateRevision: release.previousRevision,
      },
    ]) {
      const result = assessBackendRelease({
        ...migration,
        kind,
        recoveryPoint,
      });
      assert.ok(result.blockers.includes('recovery-point-unavailable'));
    }
  }
  const contract = {
    ...migration,
    kind: 'destructive',
    backfillComplete: true,
  };
  assert.deepEqual(assessBackendRelease(contract).blockers, [
    'client-migration-unproven',
  ]);
  assert.equal(
    assessBackendRelease({
      ...contract,
      compatibility: {
        ...migration.compatibility,
        clientMigrationProven: true,
      },
    }).allowed,
    true
  );
});

test('partial backfills must resume safely and finish before contraction', () => {
  const records = [{ name: 'First' }, { name: 'Second' }];
  const resume = () => {
    const next = records.find(record => !record.slug);
    if (next) next.slug = next.name.toLowerCase();
  };
  resume();
  const contract = recoveryRelease({ kind: 'destructive' });
  const assess = () =>
    assessBackendRelease({
      ...contract,
      backfillComplete: records.every(record => !!record.slug),
    });
  assert.equal(assess().allowed, false);
  records[0].name = 'Later edit';
  resume();
  assert.deepEqual(records, [
    { name: 'Later edit', slug: 'first' },
    { name: 'Second', slug: 'second' },
  ]);
  assert.equal(assess().allowed, true);
  for (const kind of ['migration', 'destructive']) {
    const candidate = recoveryRelease({ kind });
    const unsafe = { ...candidate, resumptionRehearsed: false };
    assert.equal(assessBackendRelease(unsafe).allowed, false);
    const failure = { release: candidate, ...recoveryFailure(candidate) };
    assert.equal(assessBackendFailure(failure).action, 'owner-review');
  }
});

test('rollback requires fresh post-failure evidence for this failed revision and mobile build', () => {
  const failure = recoveryFailure(release);
  const proof = failure.rollbackCompatibility;
  for (const change of [
    { checkedAt: failure.failedAt - 1 },
    { checkedAt: failure.now + 1 },
    { checkedAt: undefined },
    { candidateRevision: release.previousRevision },
    { olderMobile: { ...proof.olderMobile, revision: 'd'.repeat(40) } },
  ]) {
    const rollbackCompatibility = { ...proof, ...change };
    assert.equal(
      assessBackendFailure({ ...failure, release, rollbackCompatibility })
        .action,
      'owner-review'
    );
  }
  const stale = { ...failure, release, now: proof.checkedAt + 300_001 };
  assert.equal(assessBackendFailure(stale).action, 'owner-review');
  assert.equal(
    assessBackendFailure({ ...failure, release }).action,
    'redeploy-prior-code'
  );
});

test('rehearse failure recovery using disposable records and an old client contract', () => {
  const failure = { release: expansion, ...recoveryFailure(expansion) };
  const records = [{ name: 'Preexisting QA scenario', file: 'attachment' }];
  const files = new Map([['attachment', 'Synthetic file']]);
  const backup = structuredClone({ records, files });
  const priorWebRead = () => records.map(({ name }) => name);
  const priorWebWrite = name => records.push({ name, slug: 'expanded-record' });
  const olderMobileWrite = name => records.push({ name });
  const currentDataProof = () => ({
    ...failure.rollbackCompatibility,
    revision: release.previousRevision,
    existingRecords: priorWebRead()[0] === 'Preexisting QA scenario',
    priorWeb: {
      ...release.compatibility.priorWeb,
      read: priorWebRead().every(name => typeof name === 'string'),
    },
    olderMobile: {
      ...release.compatibility.olderMobile,
      read: records.every(({ name }) => typeof name === 'string'),
    },
  });

  olderMobileWrite('QA edit after recovery point');
  priorWebWrite('Expanded record');
  const restored = structuredClone(backup);
  assert.equal(restored.files.get(restored.records[0].file), 'Synthetic file');
  assert.equal(restored.records.length, 1);
  assert.equal(
    assessBackendFailure({
      ...failure,
      rollbackCompatibility: { ...currentDataProof(), priorWeb: false },
    }).action,
    'owner-review'
  );
  assert.equal(
    assessBackendFailure({
      ...failure,
      rollbackCompatibility: currentDataProof(),
    }).action,
    'redeploy-prior-code'
  );
  assert.deepEqual(priorWebRead(), [
    'Preexisting QA scenario',
    'QA edit after recovery point',
    'Expanded record',
  ]);

  for (const failureKind of ['migration-failure', 'uncertain']) {
    assert.equal(
      assessBackendFailure({
        ...failure,
        failure: failureKind,
        rollbackCompatibility: currentDataProof(),
      }).action,
      'owner-review'
    );
  }
});
