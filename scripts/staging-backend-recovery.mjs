const revisions = /^[0-9a-f]{40}$/;

const riskyChanges = new Set(['expansion', 'migration', 'destructive']);
const day = 86_400_000;
const immediateWindow = 5 * 60_000;

function hasRecoveryPoint(release) {
  const {
    recoveryPoint,
    deploymentId,
    previousRevision,
    now,
    releaseAt,
    recoveryDeadline,
  } = release;
  return (
    recoveryPoint?.verified === true &&
    recoveryPoint.database === true &&
    recoveryPoint.storage === true &&
    recoveryPoint.deploymentId === deploymentId &&
    recoveryPoint.revision === previousRevision &&
    Number.isSafeInteger(now) &&
    Number.isSafeInteger(releaseAt) &&
    releaseAt >= now &&
    Number.isSafeInteger(recoveryPoint.createdAt) &&
    recoveryPoint.createdAt >= 0 &&
    recoveryPoint.createdAt <= now &&
    now - recoveryPoint.createdAt <= day &&
    (release.kind === 'expansion' ||
      (Number.isSafeInteger(release.preWriteStartedAt) &&
        release.preWriteStartedAt >= 0 &&
        recoveryPoint.createdAt >= release.preWriteStartedAt &&
        now - recoveryPoint.createdAt <= immediateWindow &&
        recoveryPoint.candidateRevision === release.candidateRevision)) &&
    Number.isSafeInteger(recoveryPoint.retainedUntil) &&
    recoveryPoint.retainedUntil - releaseAt >= 7 * day &&
    (recoveryDeadline === undefined ||
      (Number.isSafeInteger(recoveryDeadline) &&
        recoveryDeadline > now &&
        recoveryPoint.retainedUntil >= recoveryDeadline))
  );
}

function hasRecoveryQuota({ quota, deploymentId }) {
  return (
    quota?.verified === true &&
    quota.deploymentId === deploymentId &&
    Number.isSafeInteger(quota.availableBytes) &&
    Number.isSafeInteger(quota.requiredBytes) &&
    quota.requiredBytes > 0 &&
    quota.availableBytes > quota.requiredBytes
  );
}

function hasCompatibility(release, compatibility, revision) {
  return (
    compatibility?.revision === revision &&
    compatibility?.deploymentId === release.deploymentId &&
    compatibility?.existingRecords === true &&
    typeof release.priorWebDeploymentId === 'string' &&
    release.priorWebDeploymentId.trim() !== '' &&
    compatibility.priorWeb?.deploymentId === release.priorWebDeploymentId &&
    typeof compatibility.olderMobile?.revision === 'string' &&
    revisions.test(compatibility.olderMobile.revision) &&
    [compatibility.priorWeb, compatibility.olderMobile].every(
      client => client.read === true && client.write === true
    )
  );
}

export function assessBackendRelease(release = {}) {
  const blockers = [];

  if (
    typeof release.deploymentId !== 'string' ||
    !release.deploymentId.trim() ||
    typeof release.previousRevision !== 'string' ||
    typeof release.candidateRevision !== 'string' ||
    !revisions.test(release.previousRevision) ||
    !revisions.test(release.candidateRevision)
  ) {
    blockers.push('missing-release-identity');
  }
  if (release.previousCodeAvailable !== true) {
    blockers.push('prior-code-unavailable');
  }

  if (
    !hasCompatibility(release, release.compatibility, release.candidateRevision)
  ) {
    blockers.push('compatibility-unproven');
  }
  if (riskyChanges.has(release.kind)) {
    if (release.kind !== 'expansion' && release.resumptionRehearsed !== true) {
      blockers.push('migration-resumption-unproven');
    }
    if (release.kind === 'destructive' && release.backfillComplete !== true) {
      blockers.push('backfill-incomplete');
    }
    if (
      release.kind === 'destructive' &&
      release.compatibility?.clientMigrationProven !== true
    ) {
      blockers.push('client-migration-unproven');
    }
    if (!hasRecoveryPoint(release)) blockers.push('recovery-point-unavailable');
    if (!hasRecoveryQuota(release)) {
      blockers.push('insufficient-recovery-quota');
    }
  } else if (release.kind !== 'routine') {
    blockers.push('unknown-change-kind');
  }

  return { allowed: blockers.length === 0, blockers };
}

export function assessBackendFailure({
  release,
  failure,
  failedAt,
  now,
  rollbackCompatibility,
} = {}) {
  if (
    failure !== 'function-failure' ||
    !['routine', 'expansion'].includes(release?.kind)
  ) {
    return { action: 'owner-review', reason: 'failure-requires-review' };
  }

  if (
    !assessBackendRelease(release).allowed ||
    !hasCompatibility(
      release,
      rollbackCompatibility,
      release.previousRevision
    ) ||
    rollbackCompatibility.candidateRevision !== release.candidateRevision ||
    rollbackCompatibility.olderMobile.revision !==
      release.compatibility.olderMobile.revision ||
    !Number.isSafeInteger(release.now) ||
    release.now < 0 ||
    !Number.isSafeInteger(failedAt) ||
    failedAt < release.now ||
    !Number.isSafeInteger(rollbackCompatibility.checkedAt) ||
    rollbackCompatibility.checkedAt <= failedAt ||
    !Number.isSafeInteger(now) ||
    rollbackCompatibility.checkedAt > now ||
    now - rollbackCompatibility.checkedAt > immediateWindow
  ) {
    return {
      action: 'owner-review',
      reason: 'rollback-compatibility-unproven',
    };
  }

  return {
    action: 'redeploy-prior-code',
    reason: 'rollback-compatibility-proven',
  };
}
