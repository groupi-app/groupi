import assert from 'node:assert/strict';
import test from 'node:test';
import { scheduledMonitor } from './staging-monitor-adapter.mjs';
import { stagingMonitorLedger } from './staging-monitor-ledger.mjs';
import { stagingGitHubLedger } from './staging-github-ledger.mjs';
import { fixture, now, repository } from './staging-github-ledger.fixture.mjs';

const projectId = 'prj_Example';
function rollout(transport, pair, overrides = {}) {
  const evidence = fixture(overrides);
  const { revision, requestKind: kind } = evidence.approval;
  const ledger = stagingGitHubLedger({
    transport,
    projectId,
    clock: () => now,
    currentTest: async () => revision,
    readEvidence: async () => evidence,
    verifyExclusiveWriters: async () => true,
  });
  return ledger.withExclusiveRollout(async () => {
    assert.equal(await ledger.claim(revision, { kind }), true);
    if (!pair) return { status: 'interrupted' };
    await ledger.publish(revision, { ...pair, kind });
    return { status: 'verified' };
  });
}

test('scheduled check skips a held rollout without looking up or probing a pair', async () => {
  const transport = repository();
  await rollout(transport);
  const head = await transport.readHead();
  const calls = [];
  const { acquire } = stagingMonitorLedger({
    transport,
    readPair: () => calls.push('lookup'),
  });
  const result = await scheduledMonitor({
    acquire,
    evidence: 20,
    botId: 77,
    fetcher: () => calls.push('probe'),
  });
  assert.equal(result.status, 'deferred');
  assert.deepEqual(calls, []);
  assert.deepEqual(await transport.readHead(), head);
});

function httpFixture() {
  const alias = 'https://test.groupi.gg';
  const immutable = 'https://groupi-fixture.vercel.app';
  const site = 'https://zany-rooster-824.convex.site';
  const backend = {
    deploymentId: 'zany-rooster-824',
    commit: 'b'.repeat(40),
    fingerprint: 'b'.repeat(40),
    environment: 'staging',
    origin: 'https://zany-rooster-824.convex.cloud',
  };
  const web = {
    deploymentId: 'dpl_abc',
    projectId: 'prj_Example',
    commit: backend.commit,
    fingerprint: backend.fingerprint,
    deploymentHost: new URL(immutable).hostname,
    environment: 'preview',
    branch: 'test',
    convexUrl: backend.origin,
    convexSiteUrl: site,
  };
  const smoke = {
    passkeyRpId: 'test.groupi.gg',
    emailDelivery: true,
    discordDelivery: false,
  };
  const fetcher = async (url, init) => {
    assert.equal(init.redirect, 'error');
    assert.ok(init.method === undefined || init.method === 'GET');
    const data = {
      [alias + '/.well-known/e2e-config.json']: web,
      [immutable + '/.well-known/e2e-config.json']: web,
      [site + '/api/v2/health']: { status: 'ok' },
      [site + '/.well-known/staging-identity']: {
        ...backend,
        configuration: {
          ...smoke,
          authOrigin: alias,
          fixtureWrites: false,
          captureMode: false,
          debugAuth: false,
          required: { auth: true, discordOAuth: true, googleOAuth: true },
        },
      },
      [alias + '/api/auth/e2e-login']: { testAuthentication: false },
      [immutable + '/api/auth/e2e-login']: { testAuthentication: false },
    };
    if ([alias + '/', immutable + '/'].includes(url)) return new Response('OK');
    assert.ok(Object.hasOwn(data, url));
    return Response.json(data[url]);
  };

  const pair = { web, backend, smoke };

  return { pair, fetcher };
}

const next = { revision: 'd'.repeat(40), approvalId: 100, runId: 13 };
async function setup(options = {}) {
  const transport = repository();
  const { pair, fetcher } = httpFixture();
  await rollout(transport, pair);
  const monitor = stagingMonitorLedger({
    transport,
    projectId,
    verifyExclusiveWriters: async () => true,
    readPair: async () => pair,
    ...options,
  });
  return { ...monitor, pair, transport, fetcher };
}

test('monitor excludes releases and monitors through publication and preserves generation', async () => {
  const { acquire, transport } = await setup();
  const { oid } = await transport.readHead();
  const lease = await acquire();
  assert.equal(lease.generation, oid);
  assert.equal((await acquire()).status, 'busy');
  await assert.rejects(rollout(transport, null, next), /Monitoring hold/);
  const report = {
    status: 'healthy',
    evidence: 20,
    attempts: ['healthy'],
    advancesQualification: false,
  };
  assert.equal(await lease.publish(report, oid), true);
  assert.equal(await lease.currentGeneration(), oid);
  await assert.rejects(rollout(transport, null, next), /Monitoring hold/);
  await lease.release();
  assert.deepEqual(transport.history()[0].monitor, {
    generation: oid,
    status: 'complete',
    report,
  });
  await rollout(transport, null, next);
});

test('independent lookup cannot substitute either deployment or omit approved smoke settings', async () => {
  for (const change of [
    pair => {
      pair.web.projectId = 'prj_Other';
    },
    pair => {
      pair.web.deploymentId = 'dpl_Other';
    },
    pair => {
      pair.backend.fingerprint = 'c'.repeat(40);
    },
    pair => {
      delete pair.smoke;
    },
  ]) {
    let lookup;
    const { acquire, transport } = await setup({
      readPair: async ({ checkpoint }) => {
        lookup = checkpoint;
        const { pair } = httpFixture();
        change(pair);
        return pair;
      },
    });
    await assert.rejects(acquire(), /Unverified monitoring pair/);
    assert.equal(lookup, fixture().checkpoint);
    await assert.rejects(rollout(transport, null, next), /Monitoring hold/);
    assert.doesNotMatch(
      (await transport.readHead()).contents,
      /Other|passkeyRpId|deploymentHost/
    );
  }
});

test('owner recovery fences interrupted writers and requires a fresh successful probe', async () => {
  let authorized = false;
  const { acquire, reconcile, transport, fetcher } = await setup({
    verifyOwnerReconciliation: async ({ head, generation }) =>
      authorized &&
      head === (await transport.readHead()).oid &&
      generation === lease.generation,
  });
  const lease = await acquire();
  const { oid } = await transport.readHead();
  await assert.rejects(reconcile(oid));
  authorized = true;
  await assert.rejects(reconcile(lease.generation));
  await reconcile(oid);
  assert.deepEqual(transport.history()[0].monitor, {
    generation: lease.generation,
    status: 'uncertain',
  });
  await assert.rejects(lease.currentGeneration());
  await assert.rejects(lease.release());
  await assert.rejects(
    rollout(transport, null, { ...next, requestKind: 'corrective' }),
    /Monitoring hold/
  );
  const result = await scheduledMonitor({
    acquire,
    fetcher,
    github: { list: async () => [] },
    botId: 77,
    evidence: 22,
  });
  assert.equal(result.status, 'healthy');
  assert.notEqual(transport.history()[0].monitor.generation, lease.generation);
  await rollout(transport, null, next);
});

test('a rollout winning the same head defers the racing monitor without probing', async () => {
  let competing;
  const { acquire, transport } = await setup({
    verifyExclusiveWriters: async () => {
      competing ??= rollout(transport, null, next);
      await competing;
      return true;
    },
  });
  assert.equal((await acquire()).status, 'busy');
  assert.equal(transport.history().at(-1).status, 'held');
});

test('two monitors racing the same version grant one lease, even after a lost publication reply', async () => {
  const { acquire, transport } = await setup();
  const leases = await Promise.all([acquire(), acquire()]);
  assert.equal(leases.filter(item => item.status === 'acquired').length, 1);
  const lease = leases.find(item => item.status === 'acquired');
  const report = {
    status: 'healthy',
    evidence: 23,
    attempts: ['healthy'],
    advancesQualification: false,
  };
  await assert.rejects(lease.publish(report, 'old'));
  await assert.rejects(
    lease.publish({ ...report, detail: 'secret' }, lease.generation)
  );
  assert.equal(transport.history()[0].monitor.status, 'pending');
  const write = transport.createCommitOnBranch;
  transport.createCommitOnBranch = async input => {
    await write(input);
    throw new Error('private diagnostic');
  };
  await assert.rejects(
    lease.publish(report, lease.generation),
    /Unconfirmed ledger update/
  );
  await assert.rejects(lease.release());
  assert.equal(transport.history()[0].monitor.status, 'published');
  await assert.rejects(rollout(transport, null, next), /Monitoring hold/);
});

test('scheduled outage blocks routine admission until the real probe closes the incident', async () => {
  const { acquire, transport, fetcher } = await setup();
  const issues = [];
  const github = {
    list: async () => structuredClone(issues),
    async create(repository, fields) {
      issues.push({
        ...fields,
        number: 1,
        state: 'open',
        user: { id: 77 },
        repository_url: 'https://api.github.com/repos/' + repository,
      });
      throw new Error('lost reply');
    },
    async update(repository, number, fields) {
      Object.assign(issues[number - 1], fields);
    },
  };
  const run = (evidence, request) =>
    scheduledMonitor({
      acquire,
      evidence,
      fetcher: request,
      github,
      botId: 77,
      wait: async () => {},
    });
  const outage = await run(31, async () => new Response(null, { status: 503 }));
  assert.deepEqual(outage.attempts, [
    'public-unavailable',
    'public-unavailable',
  ]);
  assert.equal(issues[0].state, 'open');
  assert.equal(transport.history()[0].monitor.report.status, 'unhealthy');
  await assert.rejects(rollout(transport, null, next), /Monitoring hold/);
  assert.equal((await run(32, fetcher)).status, 'healthy');
  assert.equal(issues[0].state, 'closed');
  assert.match(issues[0].body, /runs\/32/);
  await rollout(transport, null, next);
});

test('unconfirmed issue write keeps even corrective releases out until owner reconciliation and recheck', async () => {
  const { acquire, reconcile, transport } = await setup({
    verifyOwnerReconciliation: async ({ release }) =>
      release.monitor.report.evidence === 33,
  });
  await assert.rejects(
    scheduledMonitor({
      acquire,
      evidence: 33,
      botId: 77,
      fetcher: async () => new Response(null, { status: 404 }),
      github: { list: async () => [], create: async () => {} },
    }),
    /incident write unverified/
  );
  assert.equal(transport.history()[0].monitor.status, 'published');
  assert.equal((await acquire()).status, 'busy');
  const corrective = { ...next, requestKind: 'corrective' };
  await assert.rejects(rollout(transport, null, corrective), /Monitoring hold/);
  await reconcile((await transport.readHead()).oid);
  await assert.rejects(rollout(transport, null, corrective), /Monitoring hold/);
  const lease = await acquire();
  await lease.publish(
    {
      status: 'unhealthy',
      evidence: 34,
      attempts: ['pair-unverified'],
      advancesQualification: false,
    },
    lease.generation
  );
  await lease.release();
  await rollout(transport, null, corrective);
});
