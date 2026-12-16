import assert from 'node:assert/strict';
import test from 'node:test';
import { checkStaging, stagingEvent } from './staging-readiness.mjs';

const alias = 'https://test.groupi.gg';
const backendOrigin = 'https://zany-rooster-824.convex.cloud';
const host = 'groupi-abc-team.vercel.app';
const web = {
  deploymentId: 'dpl_abc',
  projectId: 'prj_abc',
  commit: 'a'.repeat(40),
  fingerprint: 'b'.repeat(40),
  deploymentHost: host,
  environment: 'preview',
  branch: 'test',
  convexUrl: backendOrigin,
  convexSiteUrl: 'https://zany-rooster-824.convex.site',
};
const backend = {
  deploymentId: 'zany-rooster-824',
  commit: web.commit,
  fingerprint: web.fingerprint,
  environment: 'staging',
  origin: backendOrigin,
};
const expected = { web, backend };

function fixture({ aliasManifest = web, backendIdentity = backend } = {}) {
  return async (url, options) => {
    assert.equal(options.redirect, 'error');
    const data = {
      [alias + '/.well-known/e2e-config.json']: aliasManifest,
      ['https://' + host + '/.well-known/e2e-config.json']: web,
      [web.convexSiteUrl + '/.well-known/staging-identity']: backendIdentity,
      [web.convexSiteUrl + '/api/v2/health']: { status: 'ok' },
    };
    assert.ok(Object.hasOwn(data, url), url);
    return Response.json(data[url]);
  };
}
const noWait = async () => {};

test('verifies the independently pinned pair at the immutable URL and alias', async () => {
  const result = await checkStaging(expected, {
    fetcher: fixture(),
    wait: noWait,
  });
  assert.equal(result.status, 'verified');
  assert.equal(result.backend.deploymentId, backend.deploymentId);
  assert.equal(result.alias, alias);
});

test('healthy outdated backend fails revision proof', async () => {
  await assert.rejects(
    checkStaging(expected, {
      fetcher: fixture({
        backendIdentity: { ...backend, commit: 'c'.repeat(40) },
      }),
      wait: noWait,
    }),
    /Backend identity mismatch/
  );
});

test('stale alias fails after bounded retries', async () => {
  let waits = 0;
  await assert.rejects(
    checkStaging(expected, {
      fetcher: fixture({ aliasManifest: { ...web, deploymentId: 'dpl_old' } }),
      wait: async () => {
        waits++;
      },
    }),
    /Staging alias/
  );
  assert.equal(waits, 4);
});

test('accepts historical generated Vercel origin, while rejecting other previews and recursion', async () => {
  const destination = 'https://' + host;
  const input = {
    name: 'deployment_status',
    claim: async () => true,
    repositoryId: 123,
    intendedProjectId: web.projectId,
    actorId: 456,
    currentTestSha: web.commit,
    web,
    payload: {
      repository: { id: 123 },
      sender: { id: 456 },
      deployment: {
        id: 10,
        sha: web.commit,
        ref: web.commit,
        creator: { id: 456 },
        production_environment: false,
      },
      deployment_status: {
        state: 'success',
        creator: { id: 456 },
        environment_url: destination,
      },
    },
  };
  assert.equal(await stagingEvent(input), 'staging-dpl_abc');
  assert.equal(
    await stagingEvent({ ...input, intendedProjectId: 'prj_other' }),
    null
  );
  assert.equal(
    await stagingEvent({ ...input, claim: async () => false }),
    null
  );
  assert.equal(
    await stagingEvent({ ...input, currentTestSha: 'd'.repeat(40) }),
    null
  );
  assert.equal(
    await stagingEvent({
      ...input,
      payload: { ...input.payload, sender: { id: 999 } },
    }),
    null
  );
  input.payload.deployment_status.environment_url = alias;
  assert.equal(await stagingEvent(input), null);
  assert.equal(
    await stagingEvent({ ...input, aliasDeploymentId: 10 }),
    'staging-dpl_abc'
  );
  input.payload.deployment_status.environment_url =
    'https://groupi-other.vercel.app';
  assert.equal(await stagingEvent(input), null);
});

test('production binding fails before making any request', async () => {
  await assert.rejects(
    checkStaging(
      { ...expected, web: { ...web, convexUrl: 'https://prod.convex.cloud' } },
      {
        fetcher: () => assert.fail('Unexpected request'),
      }
    ),
    /Invalid expected staging web identity/
  );
});

test('unexpected redirect and missing backend evidence block readiness', async () => {
  await assert.rejects(
    checkStaging(expected, { fetcher: async () => Response.redirect(alias) }),
    /Immutable web identity mismatch/
  );
  await assert.rejects(
    checkStaging(expected, { fetcher: fixture({ backendIdentity: {} }) }),
    /Backend identity mismatch/
  );
});

test('waits for alias propagation and publishes only allowlisted metadata', async () => {
  let reads = 0;
  const allow = fixture({ aliasManifest: { ...web, ignored: 'private data' } });
  const result = await checkStaging(expected, {
    fetcher: async (url, options) => {
      if (url.startsWith(alias) && ++reads === 1)
        return Response.json({ ...web, deploymentId: 'dpl_previous' });
      return allow(url, options);
    },
    wait: noWait,
  });
  assert.equal(reads, 2);
  assert.deepEqual(result.web, web);
});
