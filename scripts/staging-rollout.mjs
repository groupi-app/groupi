import { setTimeout as delay } from 'node:timers/promises';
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

function retainedAtCompletion(release, point, startedAt, completedAt) {
  const original = release.recoveryPoint;
  return (
    point?.available === true &&
    point.verified === true &&
    point.database === true &&
    point.storage === true &&
    point.deploymentId === original.deploymentId &&
    point.revision === original.revision &&
    point.candidateRevision === original.candidateRevision &&
    point.createdAt === original.createdAt &&
    Number.isSafeInteger(startedAt) &&
    Number.isSafeInteger(point.verifiedAt) &&
    point.verifiedAt >= startedAt &&
    Number.isSafeInteger(completedAt) &&
    point.verifiedAt <= completedAt &&
    Number.isSafeInteger(point.retainedUntil) &&
    point.retainedUntil - completedAt >= 7 * 86_400_000 &&
    (release.recoveryDeadline === undefined ||
      point.retainedUntil >= release.recoveryDeadline)
  );
}

export async function runStagingRollout(request, adapter, probes = {}) {
  const { revision, kind } = request;
  if (
    !fullRevision(revision) ||
    !['automatic', 'candidate', 'manual', 'corrective'].includes(kind)
  ) {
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

  let recoveryRetention;
  async function execute() {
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
    async function verifyRetained(server) {
      const pair = await checkStaging(
        { web: previous.web, backend: server },
        probes,
        { compatible: () => true }
      );
      if (
        (await adapter.verifyRecoveredCompatibility(pair, { release })) !== true
      )
        throw new Error('Retained pair unverified');
      return pair;
    }
    const now = probes.now ?? Date.now;
    async function retentionCheck(earliest) {
      const startedAt = now();
      const point = structuredClone(await adapter.readRecoveryPoint(release));
      return () =>
        startedAt >= earliest &&
        retainedAtCompletion(release, point, startedAt, now());
    }
    async function recovered(server) {
      const recovery = await verifyRetained(server);
      if (phase !== 'web-binding' && release && release.kind !== 'routine') {
        recoveryRetention = await retentionCheck(release.now);
        if (!recoveryRetention()) return outcome('owner-review', { phase });
      }
      return outcome('recovered', { phase, recovery });
    }
    async function superseded() {
      // A finished backend write can leave a mixed pair serving testers.
      if (release) await verifyRetained(backend);
      return outcome('superseded');
    }
    try {
      if ((await adapter.permitted(request)) !== true)
        return outcome('blocked-controls');
      if ((await adapter.claim(request)) !== true) return outcome('duplicate');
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
      const configuration = structuredClone(previous.targetConfiguration);
      const candidate = source(revision, configuration);
      if ((await adapter.approvesSource(candidate, configuration)) !== true)
        return outcome('blocked-approval');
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

      const policy = adapter.smokePolicy;
      if (
        policy?.passkeyRpId !== 'test.groupi.gg' ||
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
      backend = previous.backend;
      if (!reuseBackend) {
        release = structuredClone(
          await adapter.backendRelease(request, previous)
        );
        if (
          release?.deploymentId !== previous.backend?.deploymentId ||
          release?.deploymentId !== 'zany-rooster-824' ||
          release?.priorWebDeploymentId !== previous.web?.deploymentId ||
          release?.previousRevision !== previous.backend?.commit ||
          release?.candidateRevision !== revision
        )
          return outcome('blocked-recovery');
        if (
          release.kind === 'destructive' &&
          (await adapter.authorizeDestructive(release)) !== true
        )
          return outcome('blocked-destructive');
      }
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

      phase = 'recovery';
      const transition = () =>
        adapter.verifyTransition({ previous, selectedWeb, backend, candidate });
      if ((await transition()) !== true) return outcome('blocked-target');
      if (!reuseBackend) {
        if (!(await current())) return outcome('superseded');
        release = { ...release, now: (probes?.now ?? Date.now)() };
        const prerequisites = assessBackendRelease(release);
        if (!prerequisites.allowed) {
          return outcome('blocked-recovery', {
            blockers: prerequisites.blockers,
          });
        }
        phase = 'backend';
        // This call must reach a safe stopping point and reconcile any provider
        // operation before returning or throwing, even when a newer merge arrives.
        backend = await adapter.deployBackend(
          candidate,
          release,
          probes.now ?? Date.now
        );
        if (backend === false) return outcome('blocked-recovery');
        if (!identity(candidate, backend)) throw new Error('backend identity');
      }

      phase = reuseBackend ? 'backend-verification' : 'backend';
      await checkStagingBackend(backend, probes);
      phase = 'transition';
      if (!(await current())) return await superseded();

      phase = 'immutable-smoke';
      const immutableEvidence = await adapter.immutableSmoke(
        { alias: 'https://test.groupi.gg', web: selectedWeb, backend, smoke },
        probes
      );
      if (immutableEvidence?.status !== 'passed')
        throw new Error('Immutable acceptance failed');
      phase = 'transition';
      if (!(await current())) return await superseded();
      if ((await transition()) !== true)
        return outcome('owner-review', { phase });
      if (!(await current())) return await superseded();
      if (!reuseWeb) {
        phase = 'alias';
        await adapter.routeAlias({
          expected: previous.web.deploymentId,
          next: selectedWeb.deploymentId,
        });
      }
      phase = 'pair-verification';
      const verifyPair = () =>
        checkStaging({ web: selectedWeb, backend }, probes, {
          compatible: (web, server) =>
            web === selectedWeb && server === backend,
        });
      const accept = async pair => {
        const report = await adapter.smoke({ ...pair, smoke }, probes);
        if (report?.status !== 'passed')
          throw new Error('Staging smoke did not pass');
        return report;
      };
      const pair = await verifyPair();
      phase = 'smoke';
      const smokeEvidence = await accept(pair);
      phase = 'follow-up';
      const { wait = delay } = probes ?? {};
      const acceptedAt = now();
      const interval = 300_000;
      await wait(interval);
      const followUpAt = now();
      if (
        !Number.isSafeInteger(acceptedAt) ||
        !Number.isSafeInteger(followUpAt) ||
        followUpAt - acceptedAt < interval
      )
        throw new Error('Follow-up not due');
      const followUp = await verifyPair();
      const followUpEvidence = await accept(followUp);
      const verified = {
        ...pair,
        kind,
        smoke,
        immutableEvidence,
        smokeEvidence,
        acceptedAt,
        followUpAt,
        followUpEvidence,
      };
      phase = 'publication';
      if (!(await current())) return outcome('superseded');
      let confirmRetention;
      if (release && release.kind !== 'routine') {
        confirmRetention = await retentionCheck(followUpAt);
        if (!confirmRetention()) return outcome('owner-review', { phase });
      }
      if (
        (await adapter.publishIfCurrent(
          request,
          verified,
          confirmRetention
        )) !== true
      ) {
        if (await current()) return outcome('owner-review', { phase });
        return outcome('superseded');
      }
      return outcome('verified', { pair: verified, reuseWeb, reuseBackend });
    } catch {
      if (phase === 'web-build') return outcome('blocked-build', { phase });
      try {
        if (
          [
            'web-binding',
            'immutable-smoke',
            'alias',
            'pair-verification',
            'smoke',
            'follow-up',
          ].includes(phase)
        ) {
          // The adapter discards or isolates a bad candidate and reconciles the
          // alias against the retained known deployment using provider state.
          if (
            phase === 'alias' &&
            (await adapter.reconcileAlias(previous, selectedWeb)) !== true
          )
            return outcome('owner-review', { phase });
          await adapter.containWeb(previous, selectedWeb, backend);
          return await recovered(backend);
        }
        if (phase === 'backend' && release) {
          const failure = structuredClone(
            await adapter.backendFailure(request, previous)
          );
          if (
            assessBackendFailure({ ...failure, release, now: now() }).action ===
            'redeploy-prior-code'
          ) {
            await adapter.restoreBackend(previous, release, failure, now);
            return await recovered(previous.backend);
          }
        }
      } catch {
        return outcome('owner-review', { phase });
      }
      return outcome('owner-review', { phase });
    }
  }
  return adapter.withExclusiveRollout(
    execute,
    () => !recoveryRetention || recoveryRetention()
  );
}
