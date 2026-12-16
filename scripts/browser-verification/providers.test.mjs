import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openLifecycle } from './lifecycle.mjs';
import { makeProviders } from './providers.mjs';

async function setup({
  failPreflight = false,
  failBackendLookup = false,
} = {}) {
  const revision = 'c'.repeat(40);
  const backendUrl = 'https://disposable-123.convex.cloud';
  const webOrigin = 'https://disposable-abc.vercel.app';
  let backend;
  let web;
  let deployKey;
  let webFixtureKey;
  let environment;
  let backendRevision;
  let retired = false;
  const config = {
    projects: { backend: '123', web: 'prj_preview' },
    teamId: 'team_preview',
    webName: 'disposable',
    repositoryId: '456',
  };
  const lifecycle = openLifecycle({
    database: ':memory:',
    projects: config.projects,
    adapter: makeProviders({
      config,
      tokens: {
        convex: 'convex-test-token',
        vercel: 'vercel-test-token',
        fixtureSeed: '1'.repeat(64),
      },
      authorize: async claim => claim,
      pushBackend: async push => {
        assert.equal(push.backend.origin, backendUrl);
        assert.equal(push.deployKey, deployKey);
        backendRevision = push.run.revision;
      },
      fetcher: async (rawUrl, options) => {
        const url = new URL(rawUrl);
        const method = options.method;
        const body = options.body && JSON.parse(options.body);
        assert.equal(options.redirect, 'error');
        if (url.hostname === 'api.convex.dev') {
          assert.equal(
            options.headers.Authorization,
            'Bearer convex-test-token'
          );
        }
        if (url.hostname === 'api.vercel.com') {
          assert.equal(
            options.headers.Authorization,
            'Bearer vercel-test-token'
          );
          assert.equal(url.searchParams.get('teamId'), 'team_preview');
        }
        switch (method + ' ' + url.pathname) {
          case 'GET /v9/projects/prj_preview':
            return Response.json({
              id: 'prj_preview',
              name: 'disposable',
              link: {
                type: 'github',
                repoId: 456,
                productionBranch: 'main',
              },
            });
          case 'GET /v10/projects/prj_preview/env':
            return failPreflight
              ? new Response(null, { status: 503 })
              : Response.json({ envs: [] });
          case 'POST /v1/projects/123/create_deployment':
            assert.equal(body.type, 'preview');
            backend = {
              kind: 'cloud',
              projectId: 123,
              deploymentType: 'preview',
              name: 'disposable-123',
              reference: body.reference,
              deploymentUrl: backendUrl,
            };
            return Response.json(backend);
          case 'GET /v1/projects/123/list_deployments':
            if (backend && failBackendLookup) {
              failBackendLookup = false;
              return new Response(null, { status: 503 });
            }
            return Response.json(backend ? [backend] : []);
          case 'POST /v13/deployments':
            assert.equal(body.target, undefined);
            assert.equal(body.env.E2E_TESTING, 'true');
            assert.equal(body.build.env.E2E_FIXTURE_KEY, undefined);
            webFixtureKey = body.env.E2E_FIXTURE_KEY;
            assert.equal(body.gitSource.sha, revision);
            assert.equal(body.build.env.NEXT_PUBLIC_CONVEX_URL, backendUrl);
            assert.equal(body.build.env.GROUPI_DISPOSABLE_PREVIEW, 'true');
            web = {
              id: 'dpl_preview',
              target: null,
              projectId: 'prj_preview',
              meta: body.meta,
              url: new URL(webOrigin).hostname,
              readyState: 'READY',
              gitSource: body.gitSource,
            };
            return Response.json(web);
          case 'GET /v13/deployments/dpl_preview':
            return web
              ? Response.json(web)
              : new Response(null, { status: 404 });
          case 'GET /v7/deployments':
            if (web)
              assert.equal(
                url.searchParams.get('meta-groupiBrowserRun'),
                web.meta.groupiBrowserRun
              );
            return Response.json({
              deployments: web ? [{ uid: web.id, meta: web.meta }] : [],
            });
          case 'POST /api/v1/update_environment_variables':
            assert.equal(url.origin, backendUrl);
            environment ??= {};
            for (const change of body.changes)
              environment[change.name] = change.value;
            return Response.json({ changes: [] });
          case 'POST /v1/deployments/disposable-123/create_deploy_key':
            deployKey = 'preview:disposable-123|temporary';
            return Response.json({ deployKey });
          case 'POST /v1/deployments/disposable-123/delete_deploy_key':
            deployKey = undefined;
            return Response.json({});
          case 'GET /v1/deployments/disposable-123/list_deploy_keys':
            assert.equal(deployKey, undefined);
            return Response.json([]);
          case 'GET /.well-known/e2e-config.json':
            assert.equal(url.origin, webOrigin);
            return Response.json({
              environment: 'preview',
              commit: revision,
              convexUrl: backendUrl,
            });
          case 'GET /api/v2/health':
            assert.equal(url.origin, 'https://disposable-123.convex.site');
            return Response.json({ status: 'ok' });
          case 'POST /api/function': {
            assert.equal(url.origin, backendUrl);
            assert.equal(
              options.headers.Authorization,
              'Convex convex-test-token'
            );
            const values = {
              'disposableVerificationRevision:read': backendRevision,
              'deliveryCapture/queries:proof': {
                runId: environment.GROUPI_TEST_RUN_ID,
                expiresAt: Number(environment.GROUPI_TEST_RUN_EXPIRES_AT),
                channels: ['email', 'push', 'discord', 'webhook'],
              },
              'deliveryCapture/queries:list': {
                page: [
                  {
                    runId: environment.GROUPI_TEST_RUN_ID,
                    channel: 'email',
                    recipient: 'private@example.test',
                    message: 'verification token',
                  },
                ],
                isDone: true,
                continueCursor: '',
              },
              'e2e/mutations:cleanupFixtureRunBatch': {
                receipts: [],
                nextCursor: null,
              },
              'deliveryCapture/mutations:retire': { complete: true },
            };
            assert.ok(Object.hasOwn(values, body.path));
            if (body.path === 'deliveryCapture/mutations:retire')
              retired = true;
            return Response.json({
              status: 'success',
              value: values[body.path],
            });
          }
          case 'POST /v1/deployments/disposable-123/delete':
            assert.equal(environment.E2E_FIXTURE_KEY, null);
            assert.equal(retired, Boolean(web));
            backend = undefined;
            return Response.json({});
          case 'DELETE /v13/deployments/dpl_preview':
            web = undefined;
            return Response.json({});
          default:
            assert.fail(method + ' ' + url.pathname);
        }
      },
    }),
  });
  const claim = {
    id: 'trusted-claim',
    revision,
    kind: 'candidate',
  };
  return {
    lifecycle,
    claim,
    backendUrl,
    webOrigin,
    getEnvironment: () => environment,
    getWebFixtureKey: () => webFixtureKey,
    expireBackend: () => {
      backend = undefined;
    },
  };
}

test('provider control planes attest the same revision and confirm removal', async t => {
  const {
    lifecycle,
    claim,
    backendUrl,
    webOrigin,
    getEnvironment,
    getWebFixtureKey,
  } = await setup();
  t.after(() => lifecycle.close());
  const admitted = await lifecycle.admit(claim);
  const ready = await lifecycle.provision(admitted.runId);
  const environment = getEnvironment();
  assert.equal(ready.credentials.fixtureKey, environment.E2E_FIXTURE_KEY);
  assert.equal(ready.credentials.fixtureKey, getWebFixtureKey());
  assert.equal(ready.webOrigin, webOrigin);
  assert.equal(ready.backendUrl, backendUrl);
  assert.equal(environment.GROUPI_TEST_DELIVERY_MODE, 'capture');
  assert.equal(environment.GROUPI_DISPOSABLE_PREVIEW, 'true');
  assert.equal(environment.EXPO_ALLOWED_PROJECT_IDS, 'project-a');
  assert.equal(environment.EXPO_ALLOWED_APP_IDS, 'gg.groupi.mobile');
  assert.equal(
    environment.GROUPI_TEST_PUSH_FAIL_FIRST_TOKEN,
    'ExpoPushToken[synthetic-delivery]'
  );
  assert.deepEqual(await lifecycle.audit(admitted.runId), {
    status: 'verified',
    runId: admitted.runId,
    counts: { discord: 0, email: 1, push: 0, webhook: 0 },
  });
  assert.equal((await lifecycle.finish(admitted.runId)).status, 'confirmed');
  await assert.rejects(lifecycle.audit(admitted.runId), /Preview lease ended/);
});

test('repeated Vercel preflight failures release the preview slots', async t => {
  const { lifecycle, claim } = await setup({ failPreflight: true });
  t.after(() => lifecycle.close());
  for (let attempt = 0; attempt < 3; attempt++) {
    const { runId } = await lifecycle.admit({
      ...claim,
      id: 'preflight-' + attempt,
    });
    await assert.rejects(
      lifecycle.provision(runId),
      /Preview provisioning failed$/
    );
    assert.equal((await lifecycle.finish(runId)).status, 'confirmed');
  }
});

test('a provider-expired Convex preview still allows Vercel retirement', async t => {
  const { lifecycle, claim, expireBackend } = await setup();
  t.after(() => lifecycle.close());
  const { runId } = await lifecycle.admit(claim);
  assert.equal((await lifecycle.provision(runId)).status, 'ready');
  expireBackend();
  assert.equal((await lifecycle.finish(runId)).status, 'confirmed');
});

test('a backend identity lookup failure before a Vercel create releases the slot', async t => {
  const { lifecycle, claim } = await setup({ failBackendLookup: true });
  t.after(() => lifecycle.close());
  const { runId } = await lifecycle.admit(claim);
  await assert.rejects(
    lifecycle.provision(runId),
    /Preview provisioning failed$/
  );
  assert.equal((await lifecycle.finish(runId)).status, 'confirmed');
});
