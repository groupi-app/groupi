// Synthetic evidence for disposable policy and rollout rehearsals only.
function compatibility(release, revision) {
  return {
    revision,
    deploymentId: release.deploymentId,
    existingRecords: true,
    priorWeb: {
      deploymentId: release.priorWebDeploymentId,
      read: true,
      write: true,
    },
    olderMobile: { revision: 'c'.repeat(40), read: true, write: true },
  };
}

export function recoveryRelease(overrides = {}) {
  const release = {
    kind: 'routine',
    deploymentId: 'disposable',
    priorWebDeploymentId: 'web-old',
    previousRevision: 'a'.repeat(40),
    candidateRevision: 'b'.repeat(40),
    previousCodeAvailable: true,
    now: 100_000_000,
    ...overrides,
  };
  const { deploymentId, previousRevision, candidateRevision, now, kind } =
    release;
  return {
    compatibility: {
      ...compatibility(release, candidateRevision),
      clientMigrationProven: kind === 'destructive',
    },
    ...(kind !== 'routine' && {
      resumptionRehearsed: true,
      backfillComplete: kind === 'destructive',
      releaseAt: now + 1_000_000,
      preWriteStartedAt: now - 1000,
      recoveryPoint: {
        deploymentId,
        revision: previousRevision,
        candidateRevision,
        verified: true,
        database: true,
        storage: true,
        createdAt: kind === 'expansion' ? now - 86_400_000 : now - 1,
        retainedUntil: now + 605_800_000,
      },
      quota: {
        verified: true,
        deploymentId,
        availableBytes: 1024,
        requiredBytes: 512,
      },
    }),
    ...release,
  };
}

export function recoveryFailure(release) {
  return {
    failure: 'function-failure',
    failedAt: release.now + 100,
    now: release.now + 200,
    rollbackCompatibility: {
      ...compatibility(release, release.previousRevision),
      candidateRevision: release.candidateRevision,
      checkedAt: release.now + 150,
    },
  };
}
