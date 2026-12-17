const revisions = /^[0-9a-f]{40}$/;

const riskyChanges = new Set(['expansion', 'migration', 'destructive']);

function hasRecoveryPoint(release) {
  const {
    recoveryPoint,
    deploymentId,
    previousRevision,
    now,
    recoveryDeadline,
  } = release;
  return (
    recoveryPoint?.verified === true &&
    recoveryPoint.deploymentId === deploymentId &&
    recoveryPoint.revision === previousRevision &&
    Number.isSafeInteger(now) &&
    Number.isSafeInteger(recoveryDeadline) &&
    recoveryDeadline > now &&
    Number.isSafeInteger(recoveryPoint.createdAt) &&
    recoveryPoint.createdAt >= 0 &&
    recoveryPoint.createdAt <= now &&
    Number.isSafeInteger(recoveryPoint.retainedUntil) &&
    recoveryPoint.retainedUntil >= recoveryDeadline
  );
}

function hasRecoveryQuota(quota) {
  return (
    Number.isSafeInteger(quota?.availableBytes) &&
    Number.isSafeInteger(quota?.requiredBytes) &&
    quota.requiredBytes > 0 &&
    quota.availableBytes > quota.requiredBytes
  );
}

function hasCompatibility(compatibility, revision) {
  return (
    compatibility?.revision === revision &&
    compatibility?.existingRecords === true &&
    compatibility.olderMobile === true &&
    compatibility.priorWeb === true
  );
}

export function assessBackendRelease(release = {}) {
  const blockers = [];

  if (
    !release.deploymentId ||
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

  if (riskyChanges.has(release.kind)) {
    if (!hasCompatibility(release.compatibility, release.candidateRevision)) {
      blockers.push('compatibility-unproven');
    }
    if (
      release.kind === 'destructive' &&
      release.compatibility?.clientMigrationProven !== true
    ) {
      blockers.push('client-migration-unproven');
    }
    if (!hasRecoveryPoint(release)) blockers.push('recovery-point-unavailable');
    if (!hasRecoveryQuota(release.quota)) {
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
    !hasCompatibility(rollbackCompatibility, release.previousRevision)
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
