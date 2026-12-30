import { createHash } from 'node:crypto';
import { mkdir, open, readdir, rmdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { recoverEvidence } from './trusted-evidence-proof.mjs';

// Only the independent controller may supply the expected owner approval and checkpoint.
const positive = value => Number.isSafeInteger(value) && value > 0;
const objectId = value =>
  typeof value === 'string' &&
  /^[a-f0-9]{40}$/.test(value) &&
  value !== '0'.repeat(40);
const maxAge = 15 * 60 * 1000;
const fields = [
  'requestKind',
  'repository',
  'repositoryId',
  'workflowId',
  'controllerRef',
  'controller',
  'ref',
  'revision',
  'tree',
  'configuration',
  'projectId',
  'alias',
  'backendId',
  'runId',
  'runAttempt',
  'policy',
  'tests',
  'pullRequest',
  'approvalId',
  'ownerId',
  'approvedAt',
  'expiresAt',
  'qualificationDigest',
];
function exact(value, keys) {
  return (
    value &&
    typeof value === 'object' &&
    Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key))
  );
}

async function syncDirectory(directory) {
  const handle = await open(directory, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

// Offline POSIX rehearsal only. All writers must use the same pre-existing trusted directory.
export async function rehearseReleaseClaim(
  directory,
  readEvidence,
  clock,
  action
) {
  if (!isAbsolute(directory))
    throw new Error('Absolute protected ledger path required');
  const lock = join(directory, 'staging.lock');
  try {
    await mkdir(lock, { mode: 0o700 });
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Shared TEST lease held');
    throw error;
  }
  let release = true;
  try {
    const evidence = structuredClone(await readEvidence());
    const approval = verifyReleaseEvidence({ ...evidence, now: clock() });
    const keys = [
      `claim-${approval.revision}.json`,
      `approval-${approval.approvalId}.json`,
      `run-${approval.runId}.json`,
    ];
    const files = new Set(await readdir(directory));
    if (keys.some(key => files.has(key))) throw new Error('Release replay');
    release = false;
    const record = JSON.stringify({
      approval,
      checkpoint: evidence.checkpoint,
    });
    for (const key of keys) {
      const handle = await open(join(directory, key), 'wx', 0o600);
      try {
        await handle.writeFile(record);
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
    await syncDirectory(directory);
    verifyReleaseEvidence({ ...evidence, now: clock() });
    const outcome = await action(approval);
    release = ['verified', 'recovered'].includes(outcome?.status);
    return outcome;
  } finally {
    if (release) {
      await rmdir(lock);
      await syncDirectory(directory);
    }
  }
}

export function verifyReleaseEvidence({
  approval,
  records,
  checkpoint,
  now,
  verifiedQualificationDigest,
}) {
  const { observation } = recoverEvidence(records, checkpoint).at(-1);
  const observed = Date.parse(observation.observedAt);
  if (
    !exact(approval, fields) ||
    !['automatic', 'manual', 'corrective'].includes(approval.requestKind) ||
    approval.repository !== 'groupi-app/groupi' ||
    approval.controllerRef !== 'refs/heads/main' ||
    approval.ref !== 'refs/heads/test' ||
    approval.backendId !== 'zany-rooster-824' ||
    approval.alias !== 'test.groupi.gg' ||
    typeof approval.projectId !== 'string' ||
    !/^prj_[A-Za-z0-9]{1,100}$/.test(approval.projectId) ||
    !exact(approval.configuration, ['web', 'backend']) ||
    ![
      approval.controller,
      approval.revision,
      approval.tree,
      approval.configuration.web,
      approval.configuration.backend,
      approval.policy,
      approval.tests,
    ].every(objectId) ||
    ![
      approval.ownerId,
      approval.approvalId,
      approval.pullRequest,
      approval.approvedAt,
      approval.expiresAt,
      now,
    ].every(positive) ||
    typeof approval.qualificationDigest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(approval.qualificationDigest) ||
    approval.qualificationDigest !== verifiedQualificationDigest ||
    observed < approval.approvedAt ||
    now - approval.approvedAt > maxAge ||
    observed > now ||
    now >= approval.expiresAt ||
    approval.revision !== observation.source ||
    ![
      'repositoryId',
      'workflowId',
      'runId',
      'runAttempt',
      'policy',
      'tests',
    ].every(key => approval[key] === observation[key]) ||
    createHash('sha256').update(JSON.stringify(approval)).digest('hex') !==
      observation.manifestDigest
  )
    throw new Error('Invalid release evidence');
  return structuredClone(approval);
}
