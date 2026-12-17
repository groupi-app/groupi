import assert from 'node:assert/strict';
import test from 'node:test';
import { stagingFileLedger } from './staging-rollout-adapter.mjs';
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
    backendRelease: async () => ({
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
    containWeb: async () => {
      traces.push('contain-web');
      alias = originalWeb;
    },
    verifyRecoveredCompatibility: async () => {
      traces.push('verify-recovery');
      return true;
    },
    smokePolicy,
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
  const probes = {
    wait: async () => {},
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
  assert.deepEqual(scenario.traces, ['deploy-backend', 'record-candidate']);
});

test('a preview build failure preserves the working alias', async t => {
  const scenario = rehearsal(t, 'packages/shared/src/example.ts');
  scenario.adapter.buildPreview = async () => {
    throw new Error('build failed');
  };
  const result = await scenario.run();
  assert.equal(result.phase, 'web-build');
  assert.equal(scenario.alias(), 'dpl_old');
  assert.deepEqual(scenario.traces, ['deploy-backend']);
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
  scenario.adapter.backendFailure = async () => ({
    failure: 'function-failure',
    rollbackCompatibility: {
      revision: (await prepare()).previousRevision,
      existingRecords: true,
      priorWeb: true,
      olderMobile: true,
    },
  });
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
