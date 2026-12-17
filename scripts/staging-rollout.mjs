import {
  assessBackendFailure,
  assessBackendRelease,
} from './staging-backend-recovery.mjs';
import {
  checkStaging,
  checkStagingBackend,
  checkStagingWeb,
} from './staging-readiness.mjs';
import {
  fullRevision,
  stagingRolloutSource,
} from './staging-rollout-source.mjs';

function identity(source, deployment) {
  return (
    source?.revision === deployment?.commit &&
    source?.tree === deployment?.fingerprint
  );
}

export async function runStagingRollout(request, adapter, probes) {
  const { revision, kind } = request;
  if (!fullRevision(revision) || !['automatic', 'candidate'].includes(kind)) {
    throw new Error('Invalid rollout request');
  }
  const outcome = (status, details = {}) => ({
    status,
    candidateRevision: revision,
    advisory: true,
    ...details,
  });

  if (kind === 'candidate') {
    // Candidate requests are independent and cannot change the shared pair.
    return (await adapter.recordCandidate(request))
      ? outcome('candidate-recorded')
      : outcome('duplicate');
  }

  return adapter.withExclusiveRollout(async () => {
    const current = async () => (await adapter.currentTest()) === revision;
    try {
      if (!(await current())) return outcome('superseded');
    } catch {
      // No revision has been claimed and no provider writes can have started.
      return outcome('blocked-head');
    }
    let phase = 'preflight';
    let previous;
    let release;
    let selectedWeb;
    let backend;
    try {
      if (!(await adapter.claim(request))) return outcome('duplicate');
      previous = await adapter.inspect();
      if (previous.hooksControlled !== true) return outcome('blocked-hooks');
      if (
        !/^prj_[a-zA-Z0-9]+$/.test(adapter.projectId) ||
        previous.web?.projectId !== adapter.projectId ||
        previous.backend?.deploymentId !== 'zany-rooster-824'
      )
        return outcome('blocked-target');

      const source = (commit, config) =>
        stagingRolloutSource(commit, {
          cwd: adapter.cwd,
          configuration: config,
        });
      const candidate = source(revision, previous.targetConfiguration);
      const reusable = (component, deployed) => {
        if (!fullRevision(deployed?.commit)) return false;
        try {
          const prior = source(deployed.commit, previous.deployedConfiguration);
          return (
            identity(prior, deployed) &&
            prior.components[component] === candidate.components[component]
          );
        } catch {
          return false;
        }
      };
      const reuseWeb = reusable('web', previous.web);
      const reuseBackend = reusable('backend', previous.backend);

      backend = previous.backend;
      if (!reuseBackend) {
        release = await adapter.backendRelease(request, previous);
        if (
          release?.deploymentId !== previous.backend?.deploymentId ||
          release?.deploymentId !== 'zany-rooster-824' ||
          release?.priorWebDeploymentId !== previous.web?.deploymentId ||
          release?.previousRevision !== previous.backend?.commit ||
          release?.candidateRevision !== revision
        )
          return outcome('blocked-recovery');
        const prerequisites = assessBackendRelease(release);
        if (!prerequisites.allowed) {
          return outcome('blocked-recovery', {
            blockers: prerequisites.blockers,
          });
        }
        if (!(await current())) return outcome('superseded');
        phase = 'backend';
        // This call must reach a safe stopping point and reconcile any provider
        // operation before returning or throwing, even when a newer merge arrives.
        backend = await adapter.deployBackend(candidate, release);
        if (!identity(candidate, backend)) throw new Error('backend identity');
      }

      phase = reuseBackend ? 'backend-verification' : 'backend';
      await checkStagingBackend(backend, probes);
      if (!(await current())) return outcome('superseded');

      phase = 'web-build';
      selectedWeb = reuseWeb
        ? previous.web
        : await adapter.buildPreview(candidate);
      phase = 'web-binding';
      if (
        selectedWeb?.projectId !== adapter.projectId ||
        (!reuseWeb && !identity(candidate, selectedWeb))
      )
        throw new Error('web identity');
      await checkStagingWeb(selectedWeb, probes);
      if (!(await current())) return outcome('superseded');

      if (!reuseWeb) {
        phase = 'alias';
        await adapter.routeAlias({
          expected: previous.web.deploymentId,
          next: selectedWeb.deploymentId,
        });
      }
      phase = 'pair-verification';
      const pair = await checkStaging({ web: selectedWeb, backend }, probes, {
        // Each component independently matched the current candidate tree or
        // had its source and configuration equivalence proven above.
        compatible: (web, verifiedBackend) =>
          web === selectedWeb && verifiedBackend === backend,
      });
      phase = 'smoke';
      const policy = adapter.smokePolicy;
      if (
        policy?.passkeyRpId !== new URL(pair.alias).hostname ||
        typeof policy.emailDelivery !== 'boolean' ||
        typeof policy.discordDelivery !== 'boolean'
      ) {
        throw new Error('Reviewed staging smoke policy unavailable');
      }
      const smoke = {
        passkeyRpId: policy.passkeyRpId,
        emailDelivery: policy.emailDelivery,
        discordDelivery: policy.discordDelivery,
      };
      const smokeEvidence = await adapter.smoke({ ...pair, smoke }, probes);
      if (smokeEvidence?.status !== 'passed')
        throw new Error('Staging smoke did not pass');
      const verified = { ...pair, smoke, smokeEvidence };
      phase = 'publication';
      if (!(await adapter.publishIfCurrent(request, verified))) {
        return outcome('superseded');
      }
      return outcome('verified', { pair: verified, reuseWeb, reuseBackend });
    } catch {
      try {
        if (
          ['web-binding', 'alias', 'pair-verification', 'smoke'].includes(phase)
        ) {
          // The adapter discards or isolates a bad candidate and reconciles the
          // alias against the retained known deployment using provider state.
          await adapter.containWeb(previous, selectedWeb);
          const recovery = await checkStaging(
            { web: previous.web, backend },
            probes,
            { compatible: () => true }
          );
          if (
            (await adapter.verifyRecoveredCompatibility(recovery, {
              release,
            })) !== true
          ) {
            return outcome('owner-review', { phase });
          }
          return outcome('recovered', { phase, recovery });
        }
        if (phase === 'backend' && release) {
          const failure = await adapter.backendFailure(request, previous);
          if (
            assessBackendFailure({ ...failure, release }).action ===
            'redeploy-prior-code'
          ) {
            await adapter.restoreBackend(previous, release);
            const recovery = await checkStaging(previous, probes, {
              compatible: () => true,
            });
            if (
              (await adapter.verifyRecoveredCompatibility(recovery, {
                release,
              })) !== true
            ) {
              return outcome('owner-review', { phase });
            }
            return outcome('recovered', { phase, recovery });
          }
        }
      } catch {
        return outcome('owner-review', { phase });
      }
      return outcome('owner-review', { phase });
    }
  });
}
