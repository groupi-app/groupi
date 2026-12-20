import assert from 'node:assert/strict';
import { test } from 'node:test';
import { probeStaging } from './staging-monitor-probe.mjs';
import { monitorStaging } from './staging-monitor.mjs';

const expected = { generation: 'rollout-1', pair: {} };
const healthy = { status: 'healthy' };
const transient = {
  status: 'failed',
  reason: 'public-unavailable',
  transient: true,
};
const drift = { status: 'failed', reason: 'configuration-drift' };

test('a confirmed transient outage retries once and records both attempts', async () => {
  const published = [];
  const results = [transient, healthy];
  const report = await monitorStaging({
    withIdleRollout: task => task(expected),
    probe: async () => results.shift(),
    publish: async result => published.push(result),
    evidence: 42,
    wait: async () => {},
    incidents: { open: async () => [] },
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
        open: async () => [...open],
        create: async (reason, runId) => {
          open.add(reason);
          updates.push(['created', reason, runId]);
        },
        recover: async (reason, runId) => {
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

test('HTTP monitoring verifies both deployment origins and detects unsafe auth configuration', async () => {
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
  fixtureLogin = true;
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
