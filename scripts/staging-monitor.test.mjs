import assert from 'node:assert/strict';
import { test } from 'node:test';
import { probeStaging } from './staging-monitor-probe.mjs';
import { monitorStaging, githubIncidents } from './staging-monitor.mjs';
import { scheduledMonitor } from './staging-monitor-adapter.mjs';

function rehearsal() {
  const issues = [];
  const published = [];
  const github = {
    async list() {
      return structuredClone(issues);
    },
    async create(repository, fields) {
      issues.push({
        repository_url: 'https://api.github.com/repos/' + repository,
        user: { id: 77 },
        state: 'open',
        number: issues.length + 1,
        ...fields,
      });
    },
    async update(repository, number, fields) {
      assert.equal(repository, 'groupi-app/groupi');
      Object.assign(
        issues.find(issue => issue.number === number),
        fields
      );
    },
  };
  const run = (evidence, result, overrides = {}) =>
    monitorStaging({
      withIdleRollout: task => task(expected),
      probe: async () => result,
      incidents: githubIncidents({ github, botId: 77 }),
      publish: async report => {
        published.push(report);
        return true;
      },
      evidence,
      ...overrides,
    });
  return { issues, github, published, run };
}

test('one trusted issue records each distinct recurrence and full recovery', async () => {
  const { issues, run } = rehearsal();
  await run(41, { ...drift, detail: 'secret' });
  await run(42, drift);
  await run(42, drift);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].state, 'open');
  assert.doesNotMatch(issues[0].body, /secret/);
  assert.match(
    issues[0].body,
    /https:\/\/github.com\/groupi-app\/groupi\/actions\/runs\/41/
  );
  assert.equal(issues[0].body.match(/runs\/42/g).length, 1);
  await run(43, healthy);
  assert.equal(issues[0].state, 'closed');
  assert.match(issues[0].body, /runs\/43/);
});

const expected = { generation: 'rollout-1', pair: {} };
const healthy = { status: 'healthy' };
const transient = {
  status: 'failed',
  reason: 'public-unavailable',
  transient: true,
};
const drift = { status: 'failed', reason: 'configuration-drift' };

test('busy, uncertain and stale monitor leases preserve prior health and issues', async () => {
  const { github, issues, run } = rehearsal();
  await run(40, drift);
  const before = structuredClone(issues);
  let releases = 0;
  let writes = 0;
  const lease = {
    ...expected,
    status: 'acquired',
    currentGeneration: async () => 'rollout-2',
    publish: async () => {
      writes++;
      return true;
    },
    release: async () => {
      releases++;
    },
  };
  for (const claim of [
    null,
    { status: 'busy' },
    { status: 'uncertain' },
    lease,
  ]) {
    const report = await scheduledMonitor({
      acquire: async () => claim,
      github,
      botId: 77,
      evidence: 41,
      fetcher: async () => assert.fail('unexpected request'),
    });
    assert.deepEqual(report, {
      status: 'deferred',
      advancesQualification: false,
    });
  }
  assert.equal(writes, 0);
  assert.equal(releases, 1);
  assert.deepEqual(issues, before);
});

test('lost acknowledgements reconcile create, recurrence and closure without replay', async () => {
  const { github, issues, run, published } = rehearsal();
  let writes = 0;
  for (const operation of ['create', 'update']) {
    const commit = github[operation];
    github[operation] = async (...args) => {
      writes++;
      await commit(...args);
      throw new Error('sensitive response');
    };
  }
  await run(41, drift);
  const original = structuredClone(issues[0]);
  issues.push(
    { ...original, number: 2, user: { id: 88 } },
    { ...original, number: 3, repository_url: 'foreign' },
    { ...original, number: 4, pull_request: {} },
    { ...original, number: 5, body: 'prefix' + original.body }
  );
  await run(42, drift);
  await run(43, healthy);
  assert.equal(writes, 3);
  assert.deepEqual(
    issues.map(i => i.state),
    ['closed', 'open', 'open', 'open', 'open']
  );
  assert.equal(published.at(-1).status, 'healthy');
});

test('an unconfirmed close cannot advertise recovery or expose transport details', async () => {
  const { github, run, published } = rehearsal();
  await run(41, drift);
  github.update = async () => {
    throw new Error('secret');
  };
  await assert.rejects(
    run(42, healthy),
    /^Error: Staging incident write unverified$/
  );
  assert.equal(published.at(-1).status, 'unhealthy');
});

test('ambiguous bot inventory blocks creation and recovery', async () => {
  const { issues, run, published } = rehearsal();
  await run(41, drift);
  issues.push({ ...issues[0], number: 2 });
  await assert.rejects(run(42, healthy), /Ambiguous staging incident/);
  issues.pop();
  issues[0].state = 'unknown';
  await assert.rejects(run(43, drift), /Ambiguous staging incident/);
  assert.equal(issues.length, 1);
  assert.deepEqual(
    published.map(report => report.status),
    ['unhealthy', 'unhealthy']
  );
});

test('a confirmed transient outage retries once and records both attempts', async () => {
  const published = [];
  const results = [transient, healthy];
  const report = await monitorStaging({
    withIdleRollout: task => task(expected),
    probe: async () => results.shift(),
    publish: async result => published.push(result),
    evidence: 42,
    wait: async () => {},
    incidents: { recover: async () => {} },
  });

  assert.deepEqual(report.attempts, ['public-unavailable', 'healthy']);
  assert.equal(report.status, 'healthy');
  assert.equal(report.advancesQualification, false);
  assert.deepEqual(published, [report]);
});

test('persistent configuration drift creates one incident until verified recovery', async () => {
  const open = new Set();
  const updates = [];
  let result = drift;
  let probes = 0;

  const run = evidence =>
    monitorStaging({
      withIdleRollout: task => task(expected),
      probe: async () => {
        probes++;
        return result;
      },
      incidents: {
        record: async (reason, runId) => {
          if (open.has(reason)) return;
          open.add(reason);
          updates.push(['created', reason, runId]);
        },
        recover: async runId => {
          const [reason] = open;
          open.delete(reason);
          updates.push(['recovered', reason, runId]);
        },
      },
      publish: async (_, generation) => assert.equal(generation, 'rollout-1'),
      evidence,
    });

  assert.equal((await run(42)).status, 'unhealthy');
  assert.equal((await run(43)).status, 'unhealthy');
  assert.deepEqual([...open], ['configuration-drift']);
  assert.equal(probes, 2);
  result = healthy;
  assert.equal((await run(44)).status, 'healthy');
  assert.deepEqual([...open], []);
  assert.deepEqual(updates, [
    ['created', 'configuration-drift', 42],
    ['recovered', 'configuration-drift', 44],
  ]);
});

test('an active or uncertain rollout defers the check without touching staging', async () => {
  const unexpected = () => assert.fail('unexpected monitoring side effect');
  const report = await monitorStaging({
    withIdleRollout: async () => null,
    probe: unexpected,
    publish: unexpected,
    evidence: 45,
  });
  assert.deepEqual(report, {
    status: 'deferred',
    advancesQualification: false,
  });
});

function httpFixture() {
  const alias = 'https://test.groupi.gg';
  const immutable = 'https://groupi-fixture.vercel.app';
  const site = 'https://zany-rooster-824.convex.site';
  const backend = {
    deploymentId: 'zany-rooster-824',
    commit: 'a'.repeat(40),
    fingerprint: 'b'.repeat(40),
    environment: 'staging',
    origin: 'https://zany-rooster-824.convex.cloud',
  };
  const web = {
    deploymentId: 'dpl_abc',
    projectId: 'prj_abc',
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
  const requests = [];
  let fixtureLogin = false;
  const fetcher = async (url, init) => {
    requests.push(url);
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
      [alias + '/api/auth/e2e-login']: { testAuthentication: fixtureLogin },
      [immutable + '/api/auth/e2e-login']: { testAuthentication: false },
    };
    if ([alias + '/', immutable + '/'].includes(url)) return new Response('OK');
    assert.ok(Object.hasOwn(data, url));
    return Response.json(data[url]);
  };

  const pair = { web, backend, smoke };
  return {
    alias,
    immutable,
    pair,
    fetcher,
    requests,
    setFixtureLogin(enabled) {
      fixtureLogin = enabled;
    },
  };
}

test('HTTP monitoring verifies both deployment origins and detects unsafe auth configuration', async () => {
  const { alias, immutable, pair, fetcher, requests, setFixtureLogin } =
    httpFixture();
  assert.deepEqual(await probeStaging(pair, { fetcher }), healthy);
  assert.ok(requests.includes(alias + '/'));
  assert.ok(requests.includes(immutable + '/'));
  for (const outage of requests.slice()) {
    assert.deepEqual(
      await probeStaging(pair, {
        fetcher: (url, init) =>
          url === outage
            ? new Response(null, { status: 503 })
            : fetcher(url, init),
      }),
      transient,
      outage
    );
  }
  setFixtureLogin(true);
  assert.deepEqual(
    await probeStaging(pair, {
      fetcher: (url, init) =>
        url === immutable + '/api/auth/e2e-login'
          ? new Response(null, { status: 503 })
          : fetcher(url, init),
    }),
    drift
  );
  assert.deepEqual(await probeStaging(pair, { fetcher }), drift);
});

test('scheduled retry, drift and recovery stay bound to the leased generation', async () => {
  const { alias, pair, fetcher, setFixtureLogin } = httpFixture();
  const { github, issues } = rehearsal();
  const reports = [];
  let releases = 0;
  let generation = expected.generation;
  const lease = {
    status: 'acquired',
    pair,
    generation,
    currentGeneration: async () => generation,
    async publish(report, version) {
      assert.equal(version, generation);
      reports.push(report);
      return true;
    },
    release: async () => {
      releases++;
    },
  };
  const run = (evidence, request = fetcher) =>
    scheduledMonitor({
      acquire: async () => lease,
      github,
      botId: 77,
      evidence,
      fetcher: request,
      wait: async () => {},
    });
  setFixtureLogin(true);
  await run(51);
  setFixtureLogin(false);
  let aliasAttempts = 0;
  const outage = await run(52, async (url, init) => {
    if (url === alias + '/.well-known/e2e-config.json') {
      aliasAttempts++;
      return new Response(null, { status: 503 });
    }
    return fetcher(url, init);
  });
  assert.equal(aliasAttempts, 2);
  assert.deepEqual(outage.attempts, [
    'public-unavailable',
    'public-unavailable',
  ]);
  assert.deepEqual(
    issues.map(i => i.state),
    ['open', 'open']
  );
  const stale = await run(53, (url, init) => {
    generation = 'rollout-2';
    return fetcher(url, init);
  });
  assert.equal(stale.status, 'deferred');
  assert.deepEqual(
    issues.map(i => i.state),
    ['open', 'open']
  );
  assert.equal(reports.length, 2);
  generation = lease.generation;
  await run(54);
  assert.deepEqual(
    issues.map(i => i.state),
    ['closed', 'closed']
  );
  assert.equal(reports.at(-1).status, 'healthy');
  assert.equal(releases, 4);

  setFixtureLogin(true);
  await run(55);
  setFixtureLogin(false);
  const list = github.list;
  github.list = async () => {
    generation = 'rollout-3';
    return list();
  };
  assert.equal((await run(56)).status, 'deferred');
  assert.equal(issues.at(-1).state, 'open');
  assert.equal(reports.at(-1).status, 'unhealthy');

  generation = lease.generation;
  github.list = list;
  github.update = async () => {
    throw new Error('secret');
  };
  await assert.rejects(run(57), /write unverified/);
  assert.equal(releases, 6);
  assert.equal(reports.at(-1).status, 'unhealthy');
});

test('an uncertain health write retains the lease and hides provider details', async () => {
  const { pair, fetcher, setFixtureLogin } = httpFixture();
  setFixtureLogin(true);
  const { github, issues } = rehearsal();
  let released = false;
  const lease = {
    status: 'acquired',
    pair,
    generation: 'rollout-1',
    currentGeneration: async () => 'rollout-1',
    async publish() {
      throw new Error('provider secret');
    },
    async release() {
      released = true;
    },
  };
  await assert.rejects(
    scheduledMonitor({
      acquire: async () => lease,
      github,
      botId: 77,
      evidence: 61,
      fetcher,
    }),
    /Staging health publication unverified/
  );
  assert.equal(released, false);
  assert.deepEqual(issues, []);
});
