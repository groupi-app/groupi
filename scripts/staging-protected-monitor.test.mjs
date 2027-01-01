import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, now, repository } from './staging-github-ledger.fixture.mjs';
import { stagingGitHubLedger } from './staging-github-ledger.mjs';
import { completeInput } from './staging-qualification-fixture.mjs';
import { runProtectedMonitor } from './staging-protected-monitor.mjs';

async function setup() {
  const { pair } = completeInput().hosted.rollout;
  const { web, backend, alias } = pair;
  pair.smoke = {
    passkeyRpId: 'test.groupi.gg',
    emailDelivery: false,
    discordDelivery: false,
  };
  const transport = repository();
  const { projectId, commit: revision } = web;
  const ledger = stagingGitHubLedger({
    transport,
    projectId,
    clock: () => now,
    currentTest: async () => revision,
    readEvidence: async () => fixture({ revision, projectId }),
    verifyExclusiveWriters: async () => true,
  });
  await ledger.withExclusiveRollout(async () => {
    await ledger.claim(revision, { kind: 'automatic' });
    await ledger.publish(revision, pair);
    return { status: 'verified' };
  });
  const run = {
    repository: 'groupi-app/groupi',
    repositoryId: 645521167,
    workflowId: 123,
    workflowPath: '.github/workflows/staging-monitor.yml',
    ref: 'refs/heads/main',
    sha: 'a'.repeat(40),
    event: 'schedule',
    runId: 456,
    runAttempt: 1,
  };
  const requests = [];
  const options = {
    transport,
    projectId,
    botId: 789,
    controller: run.sha,
    workflowId: run.workflowId,
    readAuthenticatedRun: async () => run,
    readPair: async () => pair,
    verifyExclusiveWriters: async () => true,
    github: {
      list: async () => [],
      create: assert.fail,
      update: assert.fail,
    },
    async fetcher(url, init) {
      requests.push({ url, init });
      const path = new URL(url).pathname;
      if (path === '/') return new Response('OK');
      if (path === '/.well-known/e2e-config.json') return Response.json(web);
      if (path === '/api/v2/health') return Response.json({ status: 'ok' });
      if (path === '/api/auth/e2e-login')
        return Response.json({ testAuthentication: false });
      if (path !== '/.well-known/staging-identity') assert.fail();
      return Response.json({
        ...backend,
        configuration: {
          ...pair.smoke,
          authOrigin: alias,
          fixtureWrites: false,
          captureMode: false,
          debugAuth: false,
          required: { auth: true, discordOAuth: true, googleOAuth: true },
        },
      });
    },
  };
  return {
    options,
    requests,
    run,
    monitor: () => transport.history()[0].monitor,
  };
}

test('only the pinned scheduled controller can acquire the lease', async () => {
  const { options, requests, run, monitor } = await setup();
  for (const change of [
    { repositoryId: 1 },
    { repository: 'other/groupi' },
    { workflowPath: '.github/workflows/other.yml' },
    { workflowId: 777 },
    { ref: 'refs/heads/test' },
    { sha: 'b'.repeat(40) },
    { event: 'workflow_dispatch' },
    { runAttempt: 2 },
    { runId: '123' },
  ]) {
    await assert.rejects(
      runProtectedMonitor({
        ...options,
        readAuthenticatedRun: async () => ({ ...run, ...change }),
      }),
      /authority/
    );
  }
  await assert.rejects(runProtectedMonitor({ ...options, github: {} }));
  await assert.rejects(
    runProtectedMonitor({
      ...options,
      async readAuthenticatedRun() {
        throw new Error('private controller details');
      },
    }),
    { message: 'Protected monitoring authority unverified' }
  );
  assert.equal(monitor(), undefined);
  assert.deepEqual(requests, []);
});

test('healthy probes use anonymous reads and the authenticated run as evidence', async () => {
  const { options, requests, run, monitor } = await setup();
  const report = await runProtectedMonitor({ ...options, evidence: 111 });
  assert.deepEqual(report, {
    status: 'healthy',
    evidence: run.runId,
    attempts: ['healthy'],
    advancesQualification: false,
  });
  assert.equal(monitor().status, 'complete');
  assert.deepEqual(monitor().report, report);
  assert.ok(requests.length > 0);
  for (const { init } of requests) {
    assert.equal(init.credentials, 'omit');
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers, undefined);
  }
});

test('lost incident acknowledgement retains the published hold without a second probe', async () => {
  const { options, requests, monitor } = await setup();
  let writes = 0;
  options.github.create = async () => {
    writes++;
    throw new Error('private write details');
  };
  options.fetcher = async url => {
    requests.push(url);
    throw new Error('private probe details');
  };
  await assert.rejects(runProtectedMonitor(options), /write unverified/);
  assert.equal(monitor().status, 'published');
  assert.equal(monitor().report.status, 'unhealthy');
  assert.equal((await runProtectedMonitor(options)).status, 'deferred');
  assert.equal(requests.length, 1);
  assert.equal(writes, 1);
  assert.doesNotMatch(JSON.stringify(monitor()), /private/);
});

test('revoked writer control fails closed before publication', async () => {
  const { options, requests, monitor } = await setup();
  options.verifyExclusiveWriters = async () => requests.length === 0;
  await assert.rejects(runProtectedMonitor(options), /lease unverified/);
  assert.equal(monitor().status, 'pending');
  assert.equal(monitor().report, undefined);
});
