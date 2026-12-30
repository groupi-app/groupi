import {
  recoveryRelease,
  recoveryFailure,
} from './staging-backend-recovery.fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { stagingGitHubLedger } from './staging-github-ledger.mjs';
import {
  fixture,
  repository as ledgerRepository,
  now,
} from './staging-github-ledger.fixture.mjs';
import {
  createStagingRolloutAdapter,
  stagingFileLedger,
} from './staging-rollout-adapter.mjs';
import { runStagingRollout } from './staging-rollout.mjs';

test('an already superseded rollout does not inspect or change staging', async () => {
  const revision = 'a'.repeat(40);
  const result = await runStagingRollout(
    { revision, kind: 'automatic' },
    {
      withExclusiveRollout: callback => callback(),
      currentTest: async () => 'b'.repeat(40),
    }
  );
  assert.deepEqual(result, {
    status: 'superseded',
    candidateRevision: revision,
    advisory: true,
  });
});

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { stagingRolloutSource } from './staging-rollout-source.mjs';

const smokePolicy = {
  passkeyRpId: 'test.groupi.gg',
  emailDelivery: true,
  discordDelivery: false,
};
const configuration = { web: 'd'.repeat(40), backend: 'e'.repeat(40) };

function repository(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'staging-rollout-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
      .toString()
      .trim();
  git('init', '-q');
  const commit = (path, body) => {
    const file = join(cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body);
    git('add', '--', path);
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '--no-gpg-sign',
      '-qm',
      path
    );
    return git('rev-parse', 'HEAD');
  };
  const describe = revision =>
    stagingRolloutSource(revision, { cwd, configuration });
  return { cwd, commit, describe };
}

test('source planning proves documented component-only and shared impacts', t => {
  const repo = repository(t);
  let previous = repo.describe(repo.commit('README.md', 'baseline'));
  for (const [path, changed] of [
    ['packages/web/app/example.tsx', ['web']],
    ['convex/features/example.ts', ['backend']],
    ['packages/shared/src/example.ts', ['web', 'backend']],
    ['docs/notes.md', []],
    ['new-build-input.json', ['web', 'backend']],
    ['convex/_generated/api.d.ts', ['web', 'backend']],
    ['pnpm-lock.yaml', ['web', 'backend']],
  ]) {
    const next = repo.describe(repo.commit(path, 'new source'));
    assert.deepEqual(
      Object.keys(next.components).filter(
        component =>
          next.components[component] !== previous.components[component]
      ),
      changed,
      path
    );
    previous = next;
  }
  const changed = stagingRolloutSource(previous.revision, {
    cwd: repo.cwd,
    configuration: { ...configuration, backend: 'f'.repeat(40) },
  });
  assert.equal(changed.components.web, previous.components.web);
  assert.notEqual(changed.components.backend, previous.components.backend);
});

function rehearsal(t, changedPath) {
  const repo = repository(t);
  const initial = repo.describe(repo.commit('README.md', 'initial'));
  const candidate = repo.describe(repo.commit(changedPath, 'candidate'));
  const traces = [];
  const projectId = 'prj_Groupi';
  const origin = 'https://zany-rooster-824.convex.cloud';
  const site = 'https://zany-rooster-824.convex.site';
  const frontend = (source, suffix) => ({
    commit: source.revision,
    fingerprint: source.tree,
    projectId,
    deploymentId: 'dpl_' + suffix,
    deploymentHost: 'groupi-' + suffix + '.vercel.app',
    branch: 'test',
    environment: 'preview',
    convexUrl: origin,
    convexSiteUrl: site,
  });
  const server = source => ({
    commit: source.revision,
    fingerprint: source.tree,
    deploymentId: 'zany-rooster-824',
    environment: 'staging',
    origin,
  });
  const originalWeb = frontend(initial, 'old');
  const candidateWeb = frontend(candidate, 'new');
  const originalBackend = server(initial);
  let head = candidate.revision;
  let alias = originalWeb;
  let backend = originalBackend;
  const claims = new Set();
  const request = { kind: 'automatic', revision: candidate.revision };
  const adapter = {
    cwd: repo.cwd,
    projectId,
    approvesSource: async () => true,
    permitted: async () => true,
    withExclusiveRollout: callback => callback(),
    currentTest: async () => head,
    claim: async ({ revision }) => {
      if (claims.has(revision)) return false;
      claims.add(revision);
      return true;
    },
    recordCandidate: async () => {
      traces.push('record-candidate');
      return true;
    },
    inspect: async () => ({
      hooksControlled: true,
      projectId,
      deployedConfiguration: configuration,
      targetConfiguration: configuration,
      web: originalWeb,
      backend: originalBackend,
    }),
    verifyTransition: async () => true,
    backendRelease: async () =>
      recoveryRelease({
        kind: 'routine',
        deploymentId: originalBackend.deploymentId,
        previousRevision: initial.revision,
        priorWebDeploymentId: originalWeb.deploymentId,
        candidateRevision: candidate.revision,
        previousCodeAvailable: true,
      }),
    deployBackend: async () => {
      traces.push('deploy-backend');
      backend = server(candidate);
      return backend;
    },
    buildPreview: async () => {
      traces.push('build-preview');
      return candidateWeb;
    },
    routeAlias: async ({ expected, next }) => {
      assert.equal(expected, originalWeb.deploymentId);
      assert.equal(next, candidateWeb.deploymentId);
      traces.push('route-alias');
      alias = candidateWeb;
    },
    reconcileAlias: async () => true,
    containWeb: async () => {
      traces.push('contain-web');
      alias = originalWeb;
    },
    verifyRecoveredCompatibility: async () => {
      traces.push('verify-recovery');
      return true;
    },
    smokePolicy,
    immutableSmoke: async () => ({ status: 'passed' }),
    smoke: async expected => {
      assert.deepEqual(expected.smoke, smokePolicy);
      return { status: 'passed' };
    },
    publishIfCurrent: async ({ revision }, pair) => {
      assert.deepEqual(pair.smoke, smokePolicy);
      assert.equal(pair.smokeEvidence.status, 'passed');
      if (revision !== head) return false;
      traces.push('publish');
      return true;
    },
  };
  let time = 100_000_000;
  const probes = {
    now: () => time,
    wait: async ms => {
      time += ms;
    },
    fetcher: async url => {
      const { hostname, pathname } = new URL(url);
      if (pathname === '/api/v2/health') return Response.json({ status: 'ok' });
      if (pathname === '/.well-known/staging-identity')
        return Response.json(backend);
      if (hostname === 'test.groupi.gg') return Response.json(alias);
      return Response.json(
        hostname === originalWeb.deploymentHost ? originalWeb : candidateWeb
      );
    },
  };
  return {
    adapter,
    candidate,
    candidateWeb,
    request,
    probes,
    traces,
    run: (override = request) => runStagingRollout(override, adapter, probes),
    newHead: () => {
      head = 'f'.repeat(40);
    },
    alias: () => alias.deploymentId,
    restoreBackend: async () => {
      traces.push('restore-code');
      backend = originalBackend;
    },
  };
}

test('a backend-only rollout verifies the retained frontend and deduplicates the event', async t => {
  const scenario = rehearsal(t, 'convex/example.ts');
  const result = await scenario.run();
  assert.equal(result.status, 'verified');
  assert.equal(result.reuseWeb, true);
  assert.notEqual(result.pair.web.commit, result.pair.backend.commit);
  assert.equal((await scenario.run()).status, 'duplicate');
  assert.deepEqual(scenario.traces, ['deploy-backend', 'publish']);
});

test('a web-only rollout keeps the verified backend', async t => {
  const scenario = rehearsal(t, 'packages/web/app/example.tsx');
  assert.equal((await scenario.run()).reuseBackend, true);
  assert.deepEqual(scenario.traces, [
    'build-preview',
    'route-alias',
    'publish',
  ]);
});

test('a newer merge lets an active backend step finish, then supersedes it and keeps explicit requests', async t => {
  const scenario = rehearsal(t, 'packages/shared/src/example.ts');
  const deploy = scenario.adapter.deployBackend;
  scenario.adapter.deployBackend = async () => {
    scenario.newHead();
    return deploy();
  };
  const automatic = await scenario.run();
  assert.equal(automatic.status, 'superseded');
  const explicit = await scenario.run({
    kind: 'candidate',
    revision: automatic.candidateRevision,
  });
  assert.equal(explicit.status, 'candidate-recorded');
  assert.deepEqual(scenario.traces, [
    'build-preview',
    'deploy-backend',
    'verify-recovery',
    'record-candidate',
  ]);
});

test('a preview build failure preserves the working alias', async t => {
  const scenario = rehearsal(t, 'packages/shared/src/example.ts');
  scenario.adapter.buildPreview = async () => {
    throw new Error('build failed');
  };
  const result = await scenario.run();
  assert.equal(result.phase, 'web-build');
  assert.equal(scenario.alias(), 'dpl_old');
  assert.deepEqual(scenario.traces, []);
});

test('a wrong binding is contained and the retained pair reverified', async t => {
  const scenario = rehearsal(t, 'packages/web/app/example.tsx');
  const build = scenario.adapter.buildPreview;
  scenario.adapter.buildPreview = async () => ({
    ...(await build()),
    convexUrl: 'https://production.convex.cloud',
  });
  assert.equal((await scenario.run()).status, 'recovered');
  assert.equal(scenario.alias(), 'dpl_old');
  assert.deepEqual(scenario.traces, [
    'build-preview',
    'contain-web',
    'verify-recovery',
  ]);
});

test('uncertain backend failure stops rollout without restoring code', async t => {
  const scenario = rehearsal(t, 'convex/example.ts');
  scenario.adapter.deployBackend = async () => {
    throw new Error('ambiguous write');
  };
  scenario.adapter.backendFailure = async () => ({
    failure: 'migration-ambiguous',
  });
  const result = await scenario.run();
  assert.equal(result.status, 'owner-review');
  assert.equal(result.phase, 'backend');
  assert.deepEqual(scenario.traces, []);
});

test('recovery redeploys code only with current compatibility proof', async t => {
  const scenario = rehearsal(t, 'convex/example.ts');
  const prepare = scenario.adapter.backendRelease;
  scenario.adapter.deployBackend = async () => {
    throw new Error('function failure');
  };
  scenario.adapter.backendFailure = async () => {
    await scenario.probes.wait(200);
    return recoveryFailure(await prepare());
  };
  scenario.adapter.restoreBackend = scenario.restoreBackend;
  assert.equal((await scenario.run()).status, 'recovered');
  assert.deepEqual(scenario.traces, ['restore-code', 'verify-recovery']);
});

test('an uncontrolled Git integration blocks any rollout mutation', async t => {
  const scenario = rehearsal(t, 'packages/shared/src/example.ts');
  const inspect = scenario.adapter.inspect;
  scenario.adapter.inspect = async () => ({
    ...(await inspect()),
    hooksControlled: false,
  });
  assert.equal((await scenario.run()).status, 'blocked-hooks');
  assert.deepEqual(scenario.traces, []);
});

test('a newer head before conditional publication invalidates the result', async t => {
  const scenario = rehearsal(t, 'packages/web/app/example.tsx');
  const routeAlias = scenario.adapter.routeAlias;
  scenario.adapter.routeAlias = async request => {
    await routeAlias(request);
    scenario.newHead();
  };
  assert.equal((await scenario.run()).status, 'superseded');
  assert.deepEqual(scenario.traces, ['build-preview', 'route-alias']);
});

test('an unavailable protected head releases the lease for the next rollout', async t => {
  const { cwd } = repository(t);
  const ledger = stagingFileLedger(join(cwd, 'ledger'));
  const request = { kind: 'automatic', revision: 'a'.repeat(40) };
  const adapter = {
    withExclusiveRollout: ledger.withExclusiveRollout,
    currentTest: async () => {
      throw new Error('Protected test head unavailable');
    },
  };
  assert.equal(
    (await runStagingRollout(request, adapter)).status,
    'blocked-head'
  );
  adapter.currentTest = async () => 'b'.repeat(40);
  assert.equal(
    (await runStagingRollout(request, adapter)).status,
    'superseded'
  );
});

test('failed smoke contains the routed preview and prevents publication', async t => {
  const scenario = rehearsal(t, 'packages/web/app/example.tsx');
  scenario.adapter.smoke = async () => ({ status: 'failed' });
  assert.equal((await scenario.run()).phase, 'smoke');
  assert.equal(scenario.alias(), 'dpl_old');
  assert.deepEqual(scenario.traces, [
    'build-preview',
    'route-alias',
    'contain-web',
    'verify-recovery',
  ]);
});

test('failed immutable acceptance never exposes the candidate', async t => {
  const scenario = rehearsal(t, 'packages/shared/src/change.ts');
  scenario.adapter.immutableSmoke = async expected => {
    assert.equal(expected.web.deploymentId, 'dpl_new');
    assert.equal(expected.backend.commit, expected.web.commit);
    return { status: 'failed' };
  };
  const result = await scenario.run();
  assert.equal(result.phase, 'immutable-smoke');
  assert.equal(result.status, 'recovered');
  assert.equal(scenario.alias(), 'dpl_old');
  assert.ok(!scenario.traces.includes('route-alias'));
});

test('follow-up regression five minutes after acceptance prevents publication', async t => {
  const scenario = rehearsal(t, 'packages/web/change.ts');
  const checks = [];
  scenario.adapter.smoke = async () => {
    checks.push(scenario.probes.now());
    return { status: checks.length === 1 ? 'passed' : 'failed' };
  };
  const result = await scenario.run();
  assert.deepEqual(checks, [100_000_000, 100_300_000]);
  assert.equal(result.phase, 'follow-up');
  assert.equal(scenario.alias(), 'dpl_old');
  assert.ok(!scenario.traces.includes('publish'));
});

test('post-build provider drift blocks backend and alias writes', async t => {
  const scenario = rehearsal(t, 'packages/shared/change.ts');
  scenario.adapter.verifyTransition = async () => false;
  assert.equal((await scenario.run()).status, 'blocked-target');
  assert.deepEqual(scenario.traces, ['build-preview']);
});

test('a held manual release can retry after resume and still needs compatibility', async t => {
  const scenario = rehearsal(t, 'convex/change.ts');
  const manual = { ...scenario.request, kind: 'manual' };
  scenario.adapter.permitted = async () => false;
  assert.equal((await scenario.run(manual)).status, 'blocked-controls');
  scenario.adapter.permitted = async () => true;
  const prepare = scenario.adapter.backendRelease;
  scenario.adapter.backendRelease = async () => ({
    ...(await prepare()),
    compatibility: null,
  });
  assert.equal((await scenario.run(manual)).status, 'blocked-recovery');
  assert.deepEqual(scenario.traces, []);
});

test('an unsettled alias assignment retains the lease even when the old target is visible', async t => {
  const scenario = rehearsal(t, 'packages/web/change.ts');
  const ledger = stagingFileLedger(join(scenario.adapter.cwd, 'ledger'));
  scenario.adapter.withExclusiveRollout = ledger.withExclusiveRollout;
  scenario.adapter.routeAlias = async () => {
    throw new Error('private sentinel');
  };
  scenario.adapter.reconcileAlias = async () => false;
  const result = await scenario.run();
  assert.equal(result.status, 'owner-review');
  assert.equal(JSON.stringify(result).includes('private sentinel'), false);
  assert.deepEqual(scenario.traces, ['build-preview']);
  await assert.rejects(scenario.run(), /lease held/);
});

test('a recovery point that expired during preview preparation blocks the backend', async t => {
  const scenario = rehearsal(t, 'packages/shared/change.ts');
  const prepare = scenario.adapter.backendRelease;
  scenario.adapter.backendRelease = async () => {
    const {
      deploymentId,
      priorWebDeploymentId,
      previousRevision,
      candidateRevision,
    } = await prepare();
    return recoveryRelease({
      deploymentId,
      priorWebDeploymentId,
      previousRevision,
      candidateRevision,
      kind: 'expansion',
    });
  };
  await scenario.probes.wait(1);
  const result = await scenario.run();
  assert.deepEqual(result.blockers, ['recovery-point-unavailable']);
  assert.deepEqual(scenario.traces, ['build-preview']);
});

test('an early timer cannot certify the five-minute check', async t => {
  const scenario = rehearsal(t, 'docs/change.md');
  scenario.probes.wait = async () => {};
  const result = await scenario.run();
  assert.equal(result.phase, 'follow-up');
  assert.ok(!scenario.traces.includes('publish'));
});

test('ambiguous publication keeps the lease and never retries the write', async t => {
  const scenario = rehearsal(t, 'docs/change.md');
  const ledger = stagingFileLedger(join(scenario.adapter.cwd, 'ledger'));
  scenario.adapter.withExclusiveRollout = ledger.withExclusiveRollout;
  scenario.adapter.publishIfCurrent = async () => false;
  const result = await scenario.run();
  assert.equal(result.status, 'owner-review');
  assert.equal(result.phase, 'publication');
  await assert.rejects(scenario.run(), /lease held/);
});

test('a superseded candidate cannot release an unverified backend transition', async t => {
  const scenario = rehearsal(t, 'convex/change.ts');
  const deploy = scenario.adapter.deployBackend;
  scenario.adapter.deployBackend = async () => {
    scenario.newHead();
    return deploy();
  };
  scenario.adapter.verifyRecoveredCompatibility = async () => false;
  assert.equal((await scenario.run()).status, 'owner-review');
  assert.deepEqual(scenario.traces, ['deploy-backend']);
});

function protectedRollout(
  t,
  path = 'packages/shared/change.ts',
  approval = {}
) {
  const scenario = rehearsal(t, path);
  const {
    adapter: simulation,
    request,
    probes,
    candidate,
    candidateWeb,
  } = scenario;
  const transport = ledgerRepository();
  const { projectId, currentTest, cwd } = simulation;
  const verifyExclusiveWriters = async () => true;
  const ledger = stagingGitHubLedger({
    transport,
    projectId,
    currentTest,
    verifyExclusiveWriters: () => provider.verifyExclusiveWriters(),
    clock: () => now,
    readEvidence: () =>
      fixture({
        projectId,
        revision: request.revision,
        tree: candidate.tree,
        ...approval,
      }),
  });
  const provider = {
    verifyExclusiveWriters,
    readAlias: scenario.alias,
    readPreview: async ({ deploymentId }) =>
      deploymentId === candidateWeb.deploymentId
        ? candidateWeb
        : (await simulation.inspect()).web,
    inspect: simulation.inspect,
    buildPreview: async () => (await simulation.buildPreview()).deploymentId,
    deployBackend: simulation.deployBackend,
    backendRelease: simulation.backendRelease,
    verifyTransition: simulation.verifyTransition,
    assignAlias: ({ expected, deploymentId }) =>
      simulation.routeAlias({ expected, next: deploymentId }),
    verifyPairIdentity: async () => true,
    verifyRecoveredCompatibility: simulation.verifyRecoveredCompatibility,
    restoreBackend: scenario.restoreBackend,
  };
  const controls = {
    read: async () => ({
      paused: false,
      reconciled: true,
      healthy: true,
      automationEnabled: true,
    }),
    verifyOwner: async () => true,
  };
  const adapter = createStagingRolloutAdapter({
    cwd,
    projectId,
    ledger,
    provider,
    currentTest,
    smokePolicy,
    controls,
    authorizedPush: request,
    verifyMerge: async () => true,
  });
  // Synthetic browser verdicts keep the rehearsal offline.
  adapter.smoke = simulation.smoke;
  adapter.immutableSmoke = simulation.immutableSmoke;
  return {
    ...scenario,
    rolloutAdapter: adapter,
    provider,
    controls,
    history: transport.history,
    run: (kind = 'automatic') =>
      runStagingRollout({ ...request, kind }, adapter, probes),
  };
}

test('independent approval must match the actual tree and both configuration IDs before build or reuse', async t => {
  for (const approval of [
    { tree: 'a'.repeat(40) },
    { configuration: { ...configuration, web: 'a'.repeat(40) } },
    { configuration: { ...configuration, backend: 'a'.repeat(40) } },
  ]) {
    for (const path of ['packages/shared/change.ts', 'docs/change.md']) {
      const scenario = protectedRollout(t, path, approval);
      assert.equal((await scenario.run()).status, 'blocked-approval');
      assert.deepEqual(scenario.traces, []);
      assert.equal(scenario.history()[0].status, 'held');
    }
  }
});

test('the ledger binds and records automatic, manual and corrective origin independently of the merged revision', async t => {
  for (const kind of ['manual', 'corrective']) {
    const mismatch = protectedRollout(t);
    assert.equal((await mismatch.run(kind)).status, 'owner-review');
    assert.deepEqual(mismatch.history(), []);
    assert.deepEqual(mismatch.traces, []);
    const approved = protectedRollout(t, 'docs/change.md', {
      requestKind: kind,
    });
    assert.equal((await approved.run(kind)).status, 'verified');
    assert.equal(approved.history()[0].requestKind, kind);
    const replay = protectedRollout(t, 'docs/change.md', { requestKind: kind });
    assert.equal((await replay.run()).status, 'owner-review');
    assert.deepEqual(replay.history(), []);
  }
});

function riskyRollout(t, kind) {
  const scenario = protectedRollout(t);
  const prepare = scenario.provider.backendRelease;
  scenario.provider.backendRelease = async () => {
    const {
      deploymentId,
      previousRevision,
      priorWebDeploymentId,
      candidateRevision,
    } = await prepare();
    return recoveryRelease({
      deploymentId,
      previousRevision,
      priorWebDeploymentId,
      candidateRevision,
      kind,
    });
  };
  scenario.provider.readRecoveryPoint = async () => ({
    ...(await scenario.provider.backendRelease()).recoveryPoint,
    available: true,
    verifiedAt: scenario.probes.now(),
  });
  return scenario;
}

test('automatic destructive releases need independent owner consent for this revision, risk and release before writes', async t => {
  for (const mismatch of [
    undefined,
    { revision: 'a'.repeat(40) },
    { risk: 'migration' },
    { approvalId: 100 },
    { runId: 13 },
    { runAttempt: 2 },
    {},
  ]) {
    const scenario = riskyRollout(t, 'destructive');
    if (mismatch) {
      const approved = {
        revision: scenario.request.revision,
        risk: 'destructive',
        approvalId: 99,
        runId: 12,
        runAttempt: 1,
        ...mismatch,
      };
      scenario.controls.verifyDestructive = async binding =>
        Object.entries(approved).every(
          ([key, value]) => binding[key] === value
        );
    }
    const result = await scenario.run();
    if (mismatch && !Object.keys(mismatch).length) {
      assert.equal(result.status, 'verified');
    } else {
      assert.equal(result.status, 'blocked-destructive');
      assert.deepEqual(scenario.traces, []);
      assert.equal(scenario.history()[0].status, 'held');
    }
  }
});

test('publication requires a fresh available backup retained seven days from actual completion', async t => {
  for (const [kind, override] of [
    ['migration', { retainedUntil: 100_300_500 + 7 * 86_400_000 - 1 }],
    ['expansion', { available: false }],
    ['migration', { verified: false }],
    ['migration', { verifiedAt: 100_000_000 }],
    ['migration', { createdAt: 100_000_000 }],
    ['destructive', { storage: false }],
    ['migration', null],
    ['expansion', { retainedUntil: 100_300_500 + 7 * 86_400_000 }],
  ]) {
    const scenario = riskyRollout(t, kind);
    scenario.controls.verifyDestructive = async () => true;
    const read = scenario.provider.readRecoveryPoint;
    scenario.provider.readRecoveryPoint = async () => {
      await scenario.probes.wait(500);
      if (!override) throw new Error('backup unavailable');
      return { ...(await read()), ...override };
    };
    const result = await scenario.run();
    const success = override?.retainedUntil === 705_100_500;
    assert.equal(result.status, success ? 'verified' : 'owner-review');
    assert.equal(scenario.history()[0].status, success ? 'verified' : 'held');
    assert.deepEqual(scenario.traces, [
      'build-preview',
      'deploy-backend',
      'route-alias',
    ]);
  }
});

test('rollback checks the controller clock again after asynchronous writer checks', async t => {
  for (const delay of [0, 300_001]) {
    const scenario = protectedRollout(t, 'convex/change.ts');
    let failed = false;
    scenario.provider.deployBackend = async () => {
      throw new Error('failure');
    };
    scenario.provider.backendFailure = async () => {
      failed = true;
      await scenario.probes.wait(200);
      return recoveryFailure(await scenario.provider.backendRelease());
    };
    scenario.provider.verifyExclusiveWriters = async () => {
      if (failed) await scenario.probes.wait(delay);
      return true;
    };
    const result = await scenario.run();
    assert.equal(result.status, delay ? 'owner-review' : 'recovered');
    assert.equal(scenario.history()[0].status, delay ? 'held' : 'recovered');
    assert.equal(scenario.traces.includes('restore-code'), !delay);
  }
});

test('a destructive approval check cannot carry stale backup evidence across the write boundary', async t => {
  const scenario = riskyRollout(t, 'destructive');
  let checks = 0;
  scenario.controls.verifyDestructive = async () => {
    if (++checks === 2) await scenario.probes.wait(300_001);
    return true;
  };
  assert.equal((await scenario.run()).status, 'blocked-recovery');
  assert.deepEqual(scenario.traces, ['build-preview']);
});

test('a backup sized to planned completion cannot cover a late five-minute follow-up', async t => {
  const scenario = riskyRollout(t, 'migration');
  const prepare = scenario.provider.backendRelease;
  scenario.provider.backendRelease = async () => {
    const release = await prepare();
    release.releaseAt = 100_300_000;
    release.recoveryPoint.retainedUntil = 705_100_000;
    return release;
  };
  const wait = scenario.probes.wait;
  scenario.probes.wait = ms => wait(ms + 1);
  const result = await scenario.run();
  assert.equal(result.status, 'owner-review');
  assert.equal(result.phase, 'publication');
  assert.equal(scenario.history()[0].status, 'held');
});

test('a pause or new head during destructive approval prevents dispatch', async t => {
  for (const change of ['pause', 'head']) {
    const scenario = riskyRollout(t, 'destructive');
    let checks = 0;
    scenario.controls.verifyDestructive = async () => {
      if (++checks === 2) {
        if (change === 'head') scenario.newHead();
        else scenario.controls.read = async () => ({ paused: true });
      }
      return true;
    };
    assert.equal((await scenario.run()).status, 'owner-review');
    assert.deepEqual(scenario.traces, ['build-preview']);
    assert.equal(scenario.history()[0].status, 'held');
  }
});

test('recovery holds risky writes without a fresh seven-day snapshot even after code rollback', async t => {
  for (const kind of ['migration', 'expansion']) {
    for (const available of [false, true]) {
      const scenario = riskyRollout(t, kind);
      if (kind === 'migration') {
        scenario.rolloutAdapter.immutableSmoke = async () => ({
          status: 'failed',
        });
      } else {
        scenario.provider.deployBackend = async () => {
          throw new Error('failure');
        };
        scenario.provider.backendFailure = async () => {
          await scenario.probes.wait(200);
          return recoveryFailure(await scenario.provider.backendRelease());
        };
      }
      const read = scenario.provider.readRecoveryPoint;
      scenario.provider.readRecoveryPoint = async () => ({
        ...(await read()),
        available,
      });
      const result = await scenario.run();
      assert.ok(
        scenario.traces.includes(
          kind === 'migration' ? 'deploy-backend' : 'restore-code'
        )
      );
      assert.equal(result.status, available ? 'recovered' : 'owner-review');
      assert.equal(
        scenario.history()[0].status,
        available ? 'recovered' : 'held'
      );
    }
  }
});

test('recovery requires 168 hours remaining after the last writer check', async t => {
  for (const delay of [0, 1]) {
    const scenario = riskyRollout(t, 'migration');
    scenario.rolloutAdapter.immutableSmoke = async () => ({ status: 'failed' });
    const read = scenario.provider.readRecoveryPoint;
    scenario.provider.readRecoveryPoint = async () => {
      const point = await read();
      scenario.provider.verifyExclusiveWriters = async () => {
        await scenario.probes.wait(delay);
        return true;
      };
      return { ...point, retainedUntil: point.verifiedAt + 7 * 86_400_000 };
    };
    assert.equal(
      (await scenario.run()).status,
      delay ? 'owner-review' : 'recovered'
    );
    assert.equal(scenario.history()[0].status, delay ? 'held' : 'recovered');
  }
});
