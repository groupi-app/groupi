import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkStaging,
  checkStagingWeb,
  stagingEvent,
} from './staging-readiness.mjs';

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

test('immutable preflight and alias each require complete, current binding and build configuration', async () => {
  for (const patch of [
    { convexUrl: undefined },
    { convexSiteUrl: 'https://other.convex.site' },
    { fingerprint: 'f'.repeat(40) },
    { environment: 'production' },
    { projectId: 'prj_other' },
    { deploymentHost: undefined },
  ]) {
    const manifest = { ...web, ...patch };
    await assert.rejects(
      checkStagingWeb(web, { fetcher: async () => Response.json(manifest) }),
      /Immutable web identity mismatch/
    );
    await assert.rejects(
      checkStaging(expected, {
        fetcher: fixture({ aliasManifest: manifest }),
        wait: noWait,
      }),
      /Staging alias/
    );
  }
});

test('an alias redirect cannot be hidden by a later matching response', async () => {
  let first = true;
  await assert.rejects(
    checkStaging(expected, {
      wait: noWait,
      fetcher: async (url, options) => {
        if (url.startsWith(alias) && first) {
          first = false;
          return Response.redirect('https://' + host);
        }
        return fixture()(url, options);
      },
    }),
    /redirect/i
  );
});

test('invalid backend evidence blocks the pair before any network request', async () => {
  for (const patch of [
    { commit: [web.commit] },
    { fingerprint: [web.fingerprint] },
    { origin: undefined },
  ]) {
    let reads = 0;
    await assert.rejects(
      checkStaging(
        { web, backend: { ...backend, ...patch } },
        {
          fetcher: async () => {
            reads++;
            return Response.json(web);
          },
          wait: noWait,
        },
        { compatible: () => true }
      ),
      /Invalid expected staging backend identity/
    );
    assert.equal(reads, 0);
  }
});

test('preflight refuses non-string provider metadata before fetching configuration', async () => {
  for (const key of [
    'deploymentHost',
    'projectId',
    'deploymentId',
    'commit',
    'fingerprint',
  ]) {
    const malformed = { ...web, [key]: [web[key]] };
    await assert.rejects(
      checkStagingWeb(malformed, { fetcher: fixture() }),
      /Invalid expected staging web identity/,
      key
    );
  }
});

test('component reuse requires an affirmative compatibility decision', async () => {
  const prior = { ...backend, commit: 'd'.repeat(40) };
  for (const compatible of [async () => false, () => 'unverified']) {
    await assert.rejects(
      checkStaging(
        { web, backend: prior },
        { fetcher: fixture({ backendIdentity: prior }), wait: noWait },
        { compatible }
      ),
      /Invalid expected staging backend identity/
    );
  }
});

test('rejects a successful response from a different URL at every identity endpoint', async () => {
  for (const target of [
    'https://' + host + '/.well-known/e2e-config.json',
    alias + '/.well-known/e2e-config.json',
    web.convexSiteUrl + '/api/v2/health',
    web.convexSiteUrl + '/.well-known/staging-identity',
  ]) {
    await assert.rejects(
      checkStaging(expected, {
        wait: noWait,
        fetcher: async (url, options) => {
          const response = await fixture()(url, options);
          if (url === target)
            Object.defineProperty(response, 'url', {
              value: 'https://other.example/',
            });
          return response;
        },
      }),
      /mismatch|alias redirected|health unavailable/,
      target
    );
  }
});

test('preview preflight rejects a mutable Vercel branch alias even with matching config', async () => {
  const branch = { ...web, deploymentHost: 'groupi-git-test-team.vercel.app' };
  await assert.rejects(
    checkStagingWeb(branch, { fetcher: async () => Response.json(branch) }),
    /Invalid expected staging web identity/
  );
});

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
