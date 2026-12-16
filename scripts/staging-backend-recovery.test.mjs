import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assessBackendRelease,
  assessBackendFailure,
} from './staging-backend-recovery.mjs';

const release = {
  kind: 'routine',
  deploymentId: 'disposable',
  previousRevision: 'a'.repeat(40),
  candidateRevision: 'b'.repeat(40),
  previousCodeAvailable: true,
};

test('routine function deployment requires previous deployable code', () => {
  assert.equal(assessBackendRelease(release).allowed, true);
  assert.deepEqual(
    assessBackendRelease({ ...release, previousCodeAvailable: false }),
    { allowed: false, blockers: ['prior-code-unavailable'] }
  );
});

const expansion = {
  ...release,
  kind: 'expansion',
  now: 100,
  recoveryDeadline: 200,
  compatibility: {
    revision: release.candidateRevision,
    existingRecords: true,
    olderMobile: true,
    priorWeb: true,
  },
  recoveryPoint: {
    deploymentId: release.deploymentId,
    revision: release.previousRevision,
    verified: true,
    createdAt: 90,
    retainedUntil: 210,
  },
  quota: { availableBytes: 1024, requiredBytes: 512 },
};

test('risky deployments hold for missing, wrong-target or expiring backup and insufficient quota', () => {
  assert.equal(assessBackendRelease(expansion).allowed, true);
  for (const recoveryPoint of [
    undefined,
    { ...expansion.recoveryPoint, deploymentId: 'other' },
    { ...expansion.recoveryPoint, retainedUntil: 199 },
  ]) {
    assert.deepEqual(
      assessBackendRelease({ ...expansion, recoveryPoint }).blockers,
      ['recovery-point-unavailable']
    );
  }
  assert.deepEqual(
    assessBackendRelease({
      ...expansion,
      quota: { availableBytes: 512, requiredBytes: 512 },
    }).blockers,
    ['insufficient-recovery-quota']
  );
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
  assert.equal(
    assessBackendRelease({ ...expansion, kind: 'migration' }).allowed,
    true
  );
  const contract = { ...expansion, kind: 'destructive' };
  assert.deepEqual(assessBackendRelease(contract).blockers, [
    'client-migration-unproven',
  ]);
  assert.equal(
    assessBackendRelease({
      ...contract,
      compatibility: {
        ...expansion.compatibility,
        clientMigrationProven: true,
      },
    }).allowed,
    true
  );
});

test('rehearse failure recovery using disposable records and an old client contract', () => {
  const records = [{ name: 'Preexisting QA scenario' }];
  const priorWebRead = () => records.map(({ name }) => name);
  const olderMobileWrite = name => records.push({ name });
  const currentDataProof = () => ({
    revision: release.previousRevision,
    existingRecords: priorWebRead()[0] === 'Preexisting QA scenario',
    priorWeb: priorWebRead().every(name => typeof name === 'string'),
    olderMobile: records.every(({ name }) => typeof name === 'string'),
  });

  olderMobileWrite('QA edit after recovery point');
  records.push({ name: 'Expanded record', slug: 'expanded-record' });
  const failure = { release: expansion, failure: 'function-failure' };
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
