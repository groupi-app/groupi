import { mkdir, open, readFile, rmdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import {
  assessBackendFailure,
  assessBackendRelease,
} from './staging-backend-recovery.mjs';
import * as smokeChecks from '../packages/web/scripts/staging-smoke.mjs';
import { fullRevision } from './staging-rollout-source.mjs';

const repository = 'groupi-app/groupi';
const branch = 'refs/heads/test';
const alias = 'test.groupi.gg';
const backendId = 'zany-rooster-824';
const deploymentId = value =>
  typeof value === 'string' && /^dpl_[a-zA-Z0-9]+$/.test(value);

export function stagingPush({ name, sha, payload }, repositoryId) {
  if (
    name !== 'push' ||
    !Number.isSafeInteger(repositoryId) ||
    repositoryId < 1 ||
    payload?.repository?.id !== repositoryId ||
    payload.repository.full_name !== repository ||
    payload.ref !== branch ||
    payload.created !== false ||
    payload.deleted !== false ||
    payload.forced !== false ||
    !fullRevision(sha) ||
    sha === '0'.repeat(40) ||
    payload.after !== sha ||
    !fullRevision(payload.before) ||
    payload.before === '0'.repeat(40) ||
    payload.before === sha
  )
    return null;
  return { kind: 'automatic', revision: sha };
}

export async function currentStagingTest({ token, fetcher = fetch } = {}) {
  try {
    const response = await fetcher(
      `https://api.github.com/repos/${repository}/git/refs/heads/test`,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      }
    );
    if (response.ok && !response.redirected) {
      const ref = await response.json();
      if (
        ref?.ref === branch &&
        ref.object?.type === 'commit' &&
        fullRevision(ref.object.sha)
      ) {
        return ref.object.sha;
      }
    }
  } catch {
    // Neither credential-bearing requests nor provider errors enter reports.
  }
  throw new Error('Protected test head unavailable');
}

// The directory must be trusted, durable and shared by all callers. On runner
// loss or an uncertain mutation we deliberately retain the lease until reviewed
// recovery. GitHub Actions concurrency alone does not provide this property.
export function stagingFileLedger(directory) {
  if (!isAbsolute(directory)) throw new Error('Absolute ledger path required');

  async function record(kind, revision, value) {
    if (!fullRevision(revision)) throw new Error('Invalid ledger revision');
    const path = join(directory, `${kind}-${revision}.json`);
    let handle;
    try {
      handle = await open(path, 'wx', 0o600);
    } catch (error) {
      if (error.code === 'EEXIST') return false;
      throw error;
    }
    try {
      await handle.writeFile(JSON.stringify(value));
      await handle.sync();
    } finally {
      await handle.close();
    }
    return true;
  }

  return {
    async withExclusiveRollout(action) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const lock = join(directory, 'staging.lock');
      try {
        await mkdir(lock, { mode: 0o700 });
      } catch (error) {
        if (error.code === 'EEXIST')
          throw new Error('Staging rollout lease held');
        throw error;
      }
      const outcome = await action();
      if (outcome?.status !== 'owner-review') await rmdir(lock);
      return outcome;
    },
    async claim(revision) {
      return record('claim', revision, { revision });
    },
    async recordCandidate(revision) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      return record('candidate', revision, { revision });
    },
    async publish(revision, pair) {
      return record('pair', revision, { revision, pair });
    },
    async readPair(revision) {
      if (!fullRevision(revision)) throw new Error('Invalid ledger revision');
      return JSON.parse(
        await readFile(join(directory, `pair-${revision}.json`), 'utf8')
      );
    },
  };
}

export function createStagingRolloutAdapter({
  cwd,
  projectId,
  ledger,
  provider,
  currentTest,
  authorizedPush,
  verifyMerge,
  verifyCandidate,
  smokePolicy,
  browserTypes,
  controls,
}) {
  if (typeof projectId !== 'string' || !/^prj_[a-zA-Z0-9]+$/.test(projectId)) {
    throw new Error('Review the staging project before using the adapter');
  }
  let active = false;
  let claimed;
  let revision;
  async function permitted(request) {
    if (!controls) return false;
    const state = await controls.read();
    if (
      state?.paused !== false ||
      state.reconciled !== true ||
      !['automatic', 'manual', 'corrective'].includes(request.kind)
    )
      return false;
    if (request.kind !== 'corrective' && state.healthy !== true) return false;
    if (request.kind === 'automatic' && state.automationEnabled === true)
      return true;
    return (await controls.verifyOwner(request, state)) === true;
  }
  async function setPaused(paused, authorization) {
    if (typeof paused !== 'boolean') return false;
    // The protected control store compares its generation atomically. A pause
    // must remain available even while a provider operation owns the claim.
    const state = await controls.read();
    if (
      (await controls.verifyOwner(
        { ...authorization, kind: paused ? 'pause' : 'resume' },
        state
      )) !== true
    )
      return false;
    if (
      !paused &&
      (state?.reconciled !== true ||
        state.healthy !== true ||
        (await controls.verifyResume(state)) !== true)
    )
      return false;
    return (await controls.setPaused(paused, state)) === true;
  }
  let retainedDeployment;

  async function verifyWriterControl() {
    if (
      (await provider.verifyExclusiveWriters({
        projectId,
        alias,
        backendId,
      })) !== true
    ) {
      throw new Error('Staging writer controls unavailable');
    }
  }
  async function verifyDeployment(id) {
    if (!deploymentId(id)) throw new Error('Invalid staging deployment ID');
    const web = await provider.readPreview({ projectId, deploymentId: id });
    if (
      web?.projectId !== projectId ||
      web.deploymentId !== id ||
      web.environment !== 'preview' ||
      web.branch !== 'test'
    )
      throw new Error('Unexpected staging project or deployment');
    return web;
  }
  async function requireCurrent() {
    if (
      !active ||
      !revision ||
      !(await permitted(claimed)) ||
      (await currentTest()) !== revision
    ) {
      throw new Error('Staging lease or current revision unavailable');
    }
    await verifyWriterControl();
  }
  async function authorizeDestructive(release) {
    if (
      !active ||
      release.candidateRevision !== revision ||
      typeof controls?.verifyDestructive !== 'function'
    )
      return false;
    return (
      (await controls.verifyDestructive({
        ...ledger.releaseBinding(),
        projectId,
        backendId,
        risk: release.kind,
        previousRevision: release.previousRevision,
      })) === true
    );
  }
  async function routeAlias({ expected, next }) {
    await verifyDeployment(next);
    await requireCurrent();
    if ((await provider.readAlias({ projectId, alias })) !== expected) {
      throw new Error('Staging alias drift');
    }
    await provider.assignAlias({
      projectId,
      alias,
      expected,
      deploymentId: next,
    });
    if ((await provider.readAlias({ projectId, alias })) !== next) {
      throw new Error('Staging alias assignment could not be confirmed');
    }
  }

  return {
    permitted,
    setPaused,
    cwd,
    projectId,
    currentTest,
    smokePolicy,
    immutableSmoke: (expected, { fetcher }) =>
      smokeChecks.runImmutableStagingSmoke(expected, browserTypes, {
        fetcher,
        compatible: (web, backend) =>
          web === expected.web && backend === expected.backend,
      }),
    smoke: (expected, { fetcher }) =>
      smokeChecks.runStagingSmoke(expected, browserTypes, {
        fetcher,
        // The coordinator already proved per-component source compatibility.
        compatible: (web, backend) =>
          web === expected.web && backend === expected.backend,
      }),
    async withExclusiveRollout(action, confirmRecovery) {
      async function execute() {
        active = true;
        try {
          return await action();
        } finally {
          active = false;
          claimed = undefined;
          revision = undefined;
          retainedDeployment = undefined;
        }
      }
      return ledger.withExclusiveRollout(execute, confirmRecovery);
    },
    async claim(request) {
      if (
        !active ||
        authorizedPush?.kind !== 'automatic' ||
        request.revision !== authorizedPush.revision ||
        // Standalone automatic ledger rehearsals have no provider controls.
        // The coordinator and each forward provider write require them.
        ((controls || request.kind !== 'automatic') &&
          !(await permitted(request))) ||
        (await verifyMerge(request.revision, request)) !== true
      )
        throw new Error('Merged revision is not eligible for rollout');
      if ((await ledger.claim(request.revision, request)) !== true)
        return false;
      claimed = request;
      revision = request.revision;
      return true;
    },
    async recordCandidate(request) {
      if ((await verifyCandidate(request)) !== true)
        throw new Error('Candidate authorization unavailable');
      return ledger.recordCandidate(request.revision);
    },
    approvesSource: (candidate, configuration) =>
      ledger.approvesSource(candidate, configuration),
    async inspect() {
      await verifyWriterControl();
      const deployment = await provider.readAlias({ projectId, alias });
      const web = await verifyDeployment(deployment);
      const inspection = await provider.inspect({ projectId, backendId, web });
      retainedDeployment = deployment;
      return { ...inspection, web, hooksControlled: true };
    },
    async verifyTransition({ previous, selectedWeb, backend, candidate }) {
      await requireCurrent();
      if (
        candidate.revision !== revision ||
        previous.web.deploymentId !== retainedDeployment ||
        (await provider.readAlias({ projectId, alias })) !== retainedDeployment
      )
        return false;
      await verifyDeployment(selectedWeb.deploymentId);
      return provider.verifyTransition({
        projectId,
        backendId,
        previous,
        selectedWeb,
        backend,
        candidate,
      });
    },
    authorizeDestructive,
    backendRelease: (request, prior) => provider.backendRelease(request, prior),
    readRecoveryPoint: release =>
      provider.readRecoveryPoint({
        backendId,
        revision,
        recoveryPoint: structuredClone(release.recoveryPoint),
      }),
    async deployBackend(candidate, release, now = Date.now) {
      await requireCurrent();
      if (release.kind === 'destructive') {
        if (!(await authorizeDestructive(release)))
          throw new Error('Destructive release authorization unavailable');
        await requireCurrent();
      }
      const checked = { ...structuredClone(release), now: now() };
      if (!assessBackendRelease(checked).allowed) return false;
      return provider.deployBackend({ backendId, candidate, release: checked });
    },
    async buildPreview(candidate) {
      await requireCurrent();
      const id = await provider.buildPreview({
        projectId,
        candidate,
        assignAlias: false,
      });
      return verifyDeployment(id);
    },
    routeAlias,
    async reconcileAlias(previous, candidate) {
      if (!active || previous.web.deploymentId !== retainedDeployment)
        return false;
      await verifyWriterControl();
      return provider.reconcileAlias({
        projectId,
        alias,
        expected: retainedDeployment,
        next: candidate.deploymentId,
      });
    },
    async containWeb(previous, candidate, backend) {
      if (
        !active ||
        !claimed ||
        !controls ||
        !retainedDeployment ||
        previous.web?.deploymentId !== retainedDeployment
      ) {
        throw new Error('Prior alias identity unavailable');
      }
      await verifyWriterControl();
      const actual = await provider.readAlias({ projectId, alias });
      if (actual === retainedDeployment) return;
      // Refuse to overwrite a third-party deployment that raced this rollout.
      if (actual !== candidate?.deploymentId)
        throw new Error('Staging alias drift');
      if (
        (await provider.verifyRollbackTarget({
          projectId,
          backendId,
          web: previous.web,
          backend,
        })) !== true
      )
        throw new Error('Unsafe prior frontend');
      await verifyDeployment(actual);
      await verifyDeployment(retainedDeployment);
      if ((await provider.readAlias({ projectId, alias })) !== actual) {
        throw new Error('Staging alias drift');
      }
      await provider.assignAlias({
        projectId,
        alias,
        expected: actual,
        deploymentId: retainedDeployment,
      });
      if (
        (await provider.readAlias({ projectId, alias })) !== retainedDeployment
      ) {
        throw new Error('Staging alias recovery could not be confirmed');
      }
    },
    backendFailure: (request, prior) => provider.backendFailure(request, prior),
    async restoreBackend(previous, release, failure, now = Date.now) {
      if (
        !active ||
        !claimed ||
        !controls ||
        !retainedDeployment ||
        previous.web?.deploymentId !== retainedDeployment ||
        release.candidateRevision !== revision ||
        release.deploymentId !== backendId ||
        (await provider.readAlias({ projectId, alias })) !== retainedDeployment
      )
        throw new Error('Staging lease or recovery target unavailable');
      await verifyWriterControl();
      if (
        assessBackendFailure({ ...failure, release, now: now() }).action !==
        'redeploy-prior-code'
      )
        throw new Error('Rollback proof unavailable');
      return provider.restoreBackend({ backendId, previous, release });
    },
    verifyRecoveredCompatibility: (pair, context) =>
      provider.verifyRecoveredCompatibility(pair, context),
    async publishIfCurrent(request, pair, confirmRetention) {
      if (
        !active ||
        revision !== request.revision ||
        (await currentTest()) !== revision
      )
        return false;
      await verifyWriterControl();
      if (
        (await provider.readAlias({ projectId, alias })) !==
          pair.web.deploymentId ||
        (await provider.verifyPairIdentity({ projectId, backendId, pair })) !==
          true
      )
        throw new Error('Staging provider state drifted before publication');
      if (controls && !(await permitted(claimed)))
        throw new Error('Release controls changed');
      if ((await currentTest()) !== revision) return false;
      if (confirmRetention && !confirmRetention()) return false;
      return ledger.publish(revision, pair, confirmRetention);
    },
  };
}
