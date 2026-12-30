import assert from 'node:assert/strict';
import test from 'node:test';
import { runImmutableStagingSmoke, runStagingSmoke } from './staging-smoke.mjs';

test('keeps browser work closed and returns a sanitized report when pair verification fails', async () => {
  const result = await runStagingSmoke(
    {},
    {
      chromium: {
        launch: () => assert.fail('Browser launched without verified pair'),
      },
    },
    {
      fetcher: async () => {
        throw new Error('private provider response');
      },
    }
  );
  assert.deepEqual(result, {
    version: 1,
    status: 'failed',
    signedInBehavior: 'unverified',
    failures: ['pair-unverified'],
    checks: [],
  });
});

const alias = 'https://test.groupi.gg';
const immutable = 'https://groupi-fixture.vercel.app';
const site = 'https://zany-rooster-824.convex.site';
const backend = {
  deploymentId: 'zany-rooster-824',
  environment: 'staging',
  commit: 'a'.repeat(40),
  fingerprint: 'b'.repeat(40),
  origin: 'https://zany-rooster-824.convex.cloud',
};
const pair = {
  status: 'verified',
  alias,
  backend,
  web: {
    deploymentId: 'dpl_fixture',
    projectId: 'prj_fixture',
    commit: backend.commit,
    fingerprint: backend.fingerprint,
    branch: 'test',
    environment: 'preview',
    deploymentHost: new URL(immutable).hostname,
    convexSiteUrl: site,
    convexUrl: backend.origin,
  },
};
const expected = {
  web: pair.web,
  backend,
  smoke: {
    passkeyRpId: 'test.groupi.gg',
    emailDelivery: true,
    discordDelivery: false,
  },
};
const configuration = {
  authOrigin: alias,
  passkeyRpId: 'test.groupi.gg',
  fixtureWrites: false,
  captureMode: false,
  debugAuth: false,
  emailDelivery: true,
  discordDelivery: false,
  required: { auth: true, discordOAuth: true, googleOAuth: true },
};
function configFetcher(overrides = {}, fixtureLogin = false) {
  return async (url, options) => {
    if (options.method === 'POST') {
      if ([site + '/bug-reports', site + '/bug-reports/receipt'].includes(url))
        return Response.json(
          { status: 'failed', code: 'forbidden' },
          { status: 403 }
        );
      if (
        [alias, immutable].some(
          origin => url === origin + '/api/bug-reports/receipt'
        )
      )
        return Response.json(
          { status: 'failed', code: 'invalid-submission-id' },
          { status: 400 }
        );
      assert.fail('Unexpected POST');
    }
    if (url === site + '/api/v2/health') return Response.json({ status: 'ok' });
    if (
      [alias, immutable].some(
        origin => url === origin + '/.well-known/e2e-config.json'
      )
    )
      return Response.json(pair.web);
    if (url === site + '/.well-known/staging-identity') {
      return Response.json({
        ...backend,
        environment: 'staging',
        configuration: { ...configuration, ...overrides },
      });
    }
    if (
      [alias, immutable].some(origin => url === origin + '/api/auth/e2e-login')
    )
      return Response.json({ testAuthentication: fixtureLogin });
    assert.fail('Unexpected remote probe');
  };
}

test('rejects unsafe web test authentication even when the backend attests to safe settings', async () => {
  const result = await runStagingSmoke(
    expected,
    {},
    {
      fetcher: configFetcher({}, true),
    }
  );
  assert.deepEqual(result.failures, ['configuration-drift']);
  assert.deepEqual(result.checks, []);
});

for (const drift of [
  { authOrigin: 'https://groupi.gg' },
  { passkeyRpId: 'groupi.gg' },
  { emailDelivery: false },
  { fixtureWrites: true },
  { captureMode: true },
  { required: { auth: false, discordOAuth: true, googleOAuth: true } },
]) {
  test(
    'configuration drift blocks the browser run for ' + Object.keys(drift)[0],
    async () => {
      const result = await runStagingSmoke(
        expected,
        {},
        {
          fetcher: configFetcher(drift),
        }
      );
      assert.deepEqual(result.failures, ['configuration-drift']);
      assert.deepEqual(result.checks, []);
    }
  );
}

// Replay browser traffic at the adapter boundary with no network or deployment access.
function browserFixture(faults = {}) {
  const forwarded = [];
  const forms = [];
  const contained = [];
  const browserTypes = Object.fromEntries(
    ['chromium', 'firefox', 'webkit'].map(engine => [
      engine,
      {
        launch: async () => ({
          close: async () => {},
          newContext: async options => {
            assert.deepEqual(options, { serviceWorkers: 'block' });
            let scriptInstalled = false;
            let http;
            let ws;
            let contextEvents = {};
            let origin;
            const fixture = async (url, resourceType, method = 'GET') => {
              await http({
                request: () => ({
                  method: () => method,
                  url: () => url,
                  resourceType: () => resourceType,
                  isNavigationRequest: () => resourceType === 'document',
                }),
                abort: async () => {},
                fulfill: async response => {
                  if (response.status === 204) contained.push(url);
                },
                fetch: async () => {
                  forwarded.push(method);
                  if (url.endsWith('/report-bug')) forms.push(url);
                  return {
                    status: () =>
                      faults.script && resourceType === 'script' ? 500 : 200,
                    headers: () => ({}),
                  };
                },
              });
            };
            return {
              close: async () => {},
              addInitScript: async script => {
                const navigator = { prototype: { serviceWorker: {} } };
                new Function('Navigator', `(${script})()`)(navigator);
                assert.equal('serviceWorker' in navigator.prototype, false);
                scriptInstalled = true;
              },
              route: async (_, callback) => {
                http = callback;
              },
              routeWebSocket: async (_, callback) => {
                ws = callback;
              },
              newPage: async () => ({
                on: (event, callback) => {
                  contextEvents[event] = callback;
                },
                goto: async url => {
                  assert.equal(scriptInstalled, true);
                  origin = new URL(url).origin;
                  if (url === origin + '/report-bug') {
                    await fixture(url, 'document');
                    if (faults.reportWrite) {
                      await fixture(
                        origin + '/api/bug-reports',
                        'fetch',
                        'POST'
                      );
                      await fixture(
                        origin + '/api/bug-reports/receipt',
                        'fetch',
                        'POST'
                      );
                    }
                    return;
                  }
                  await fixture(origin, 'document');
                  await fixture(origin + '/_next/static/chunk.js', 'script');
                  if (faults.telemetry)
                    await fixture(origin + '/monitoring?o=1', 'fetch', 'POST');
                  if (faults.telemetryLookalike)
                    await fixture(
                      origin + '/monitoring/extra',
                      'fetch',
                      'POST'
                    );
                  if (faults.httpWrite)
                    await fixture(
                      origin + '/api/auth/sign-in/magic-link',
                      'fetch',
                      'POST'
                    );
                  if (faults.script) contextEvents.pageerror();
                  ws({
                    url: () =>
                      (faults.origin
                        ? 'wss://production.convex.cloud'
                        : 'wss://zany-rooster-824.convex.cloud') +
                      '/api/1.31.4/sync',
                    close: async () => {},
                    connectToServer: () => ({
                      send: () => forwarded.push('WebSocket'),
                    }),
                    onMessage: callback => {
                      if (faults.socketQuery)
                        callback(
                          JSON.stringify({
                            type: 'ModifyQuerySet',
                            modifications: [faults.socketQuery],
                          })
                        );
                      if (faults.socketWrite)
                        callback(
                          '{"type":"Mutation","udfPath":"presence:updateLastSeen","args":[{}]}'
                        );
                    },
                  });
                },
                waitForURL: async () => {},
                getByRole: (role, { name }) => ({
                  first() {
                    return this;
                  },
                  waitFor: async () => {
                    if (
                      faults.noForm &&
                      role === 'textbox' &&
                      name === 'What happened?'
                    )
                      throw new Error('Missing report description');
                  },
                  click: async () => {},
                  focus: async () => {},
                  evaluate: async () => true,
                }),
                evaluate: async (_, args) =>
                  args?.publicQuery ? !faults.connection : true,
              }),
            };
          },
        }),
      },
    ])
  );
  return { browserTypes, forwarded, contained, forms };
}

test('checks only the immutable frontend before cutover and rechecks its identity', async () => {
  const urls = [];
  const { browserTypes } = browserFixture();
  const result = await runImmutableStagingSmoke(expected, browserTypes, {
    fetcher: (url, options) => {
      urls.push(url);
      return configFetcher()(url, options);
    },
  });
  assert.equal(result.status, 'passed');
  assert.equal(result.signedInBehavior, 'unverified');
  assert.deepEqual(
    result.checks.map(({ engine, target }) => [engine, target]),
    [
      ['chromium', 'immutable'],
      ['firefox', 'immutable'],
      ['webkit', 'immutable'],
    ]
  );
  assert.ok(urls.every(url => !url.startsWith(alias)));
  for (const url of [
    immutable + '/.well-known/e2e-config.json',
    immutable + '/api/auth/e2e-login',
    site + '/api/v2/health',
  ])
    assert.equal(urls.filter(value => value === url).length, 2);
});

test('reports both verified targets for every browser and marks signed-in behavior unverified', async () => {
  const { browserTypes } = browserFixture();
  const result = await runStagingSmoke(expected, browserTypes, {
    fetcher: configFetcher(),
  });
  assert.equal(result.status, 'passed');
  assert.equal(result.signedInBehavior, 'unverified');
  assert.deepEqual(
    result.checks.map(({ engine, target }) => [engine, target]),
    [
      ['chromium', 'alias'],
      ['chromium', 'immutable'],
      ['firefox', 'alias'],
      ['firefox', 'immutable'],
      ['webkit', 'alias'],
      ['webkit', 'immutable'],
    ]
  );
});

test('reports wrong sockets, broken scripts, mutations and failed public queries without forwarding writes', async () => {
  const { browserTypes, forwarded } = browserFixture({
    origin: true,
    script: true,
    httpWrite: true,
    connection: true,
  });
  const result = await runStagingSmoke(expected, browserTypes, {
    fetcher: configFetcher(),
  });
  assert.equal(result.status, 'failed');
  assert.deepEqual(result.checks[0].failures, [
    'asset-or-document',
    'assets-missing',
    'http-write-blocked',
    'javascript-error',
    'public-query-unavailable',
    'socket-origin',
  ]);
  assert.ok(forwarded.every(method => method === 'GET'));
});

test('blocks Convex mutation frames even on the verified backend socket', async () => {
  const { browserTypes, forwarded } = browserFixture({ socketWrite: true });
  const result = await runStagingSmoke(expected, browserTypes, {
    fetcher: configFetcher(),
  });
  assert.equal(result.status, 'failed');
  assert.deepEqual(result.checks[0].failures, ['socket-write-blocked']);
  assert.ok(forwarded.every(method => method === 'GET'));
});

test('contains same-origin telemetry without forwarding it', async () => {
  const { browserTypes, forwarded, contained } = browserFixture({
    telemetry: true,
  });
  const result = await runStagingSmoke(expected, browserTypes, {
    fetcher: configFetcher(),
  });
  assert.equal(result.status, 'passed');
  assert.ok(result.checks.every(check => check.containedTelemetry === 1));
  assert.equal(contained.length, result.checks.length);
  assert.ok(forwarded.every(method => method === 'GET'));
});

test('rejects POSTs to telemetry lookalike paths', async () => {
  const { browserTypes, forwarded, contained } = browserFixture({
    telemetryLookalike: true,
  });
  const result = await runStagingSmoke(expected, browserTypes, {
    fetcher: configFetcher(),
  });
  assert.deepEqual(result.checks[0].failures, ['http-write-blocked']);
  assert.deepEqual(contained, []);
  assert.ok(forwarded.every(method => method === 'GET'));
});

for (const udfPath of [
  'auth/queries:getCurrentUser',
  'notifications/queries:getUnreadNotificationCount',
  'friends/queries:getPendingRequests',
]) {
  test(`allows the anonymous ${udfPath} subscription`, async () => {
    const { browserTypes, forwarded } = browserFixture({
      socketQuery: { type: 'Add', udfPath, args: [{}] },
    });
    const result = await runStagingSmoke(expected, browserTypes, {
      fetcher: configFetcher(),
    });
    assert.equal(result.status, 'passed');
    assert.equal(
      forwarded.filter(method => method === 'WebSocket').length,
      result.checks.length
    );
  });
}

for (const [name, overrides] of Object.entries({
  'non-allowlisted path': { udfPath: 'friends/queries:list' },
  'non-empty args': { args: [{ userId: 'fixture' }] },
  'empty array arg': { args: [[]] },
  'null arg': { args: [null] },
  'component path': { componentPath: 'fixture' },
})) {
  test(`blocks a subscription with ${name}`, async () => {
    const { browserTypes, forwarded } = browserFixture({
      socketQuery: {
        type: 'Add',
        udfPath: 'friends/queries:getPendingRequests',
        args: [{}],
        ...overrides,
      },
    });
    const result = await runStagingSmoke(expected, browserTypes, {
      fetcher: configFetcher(),
    });
    assert.deepEqual(result.checks[0].failures, ['socket-write-blocked']);
    assert.ok(forwarded.every(method => method === 'GET'));
  });
}

test('loads the report form on each target without allowing browser submissions or receipt requests', async () => {
  const { browserTypes, forms, forwarded } = browserFixture({
    reportWrite: true,
  });
  const result = await runStagingSmoke(expected, browserTypes, {
    fetcher: configFetcher(),
  });
  assert.deepEqual(
    forms,
    Array(3)
      .fill([alias + '/report-bug', immutable + '/report-bug'])
      .flat()
  );
  assert.ok(forwarded.every(method => method === 'GET'));
  for (const check of result.checks)
    assert.deepEqual(check.failures, ['http-write-blocked']);
});

test('fails when the report description is missing', async () => {
  const { browserTypes } = browserFixture({ noForm: true });
  const result = await runStagingSmoke(expected, browserTypes, {
    fetcher: configFetcher(),
  });
  assert.equal(result.status, 'failed');
  assert.deepEqual(result.checks[0].failures, ['browser-journey']);
});

for (const [run, origins] of [
  [runImmutableStagingSmoke, [immutable]],
  [runStagingSmoke, [alias, immutable]],
]) {
  test(
    run.name + ' sends only empty, anonymous, redirect-free negative probes',
    async () => {
      const posts = [];
      const { browserTypes } = browserFixture();
      const result = await run(expected, browserTypes, {
        fetcher: (url, options) => {
          if (options.method === 'POST') posts.push({ url, options });
          return configFetcher()(url, options);
        },
      });
      assert.equal(result.status, 'passed');
      assert.deepEqual(
        posts.map(post => post.url),
        [
          site + '/bug-reports',
          site + '/bug-reports/receipt',
          ...origins.map(origin => origin + '/api/bug-reports/receipt'),
        ]
      );
      for (const { options } of posts) {
        assert.equal(options.body, '{}');
        assert.deepEqual(options.headers, {
          'Content-Type': 'application/json',
        });
        assert.equal(options.credentials, 'omit');
        assert.equal(options.redirect, 'error');
        assert.equal(options.cache, 'no-store');
      }
    }
  );

  test(
    run.name + ' never probes a substituted backend or unreviewed host',
    async () => {
      for (const patch of [
        { convexSiteUrl: 'https://other.convex.site' },
        { deploymentHost: 'groupi.gg' },
      ]) {
        const requests = [];
        const result = await run(
          { ...expected, web: { ...expected.web, ...patch } },
          browserFixture().browserTypes,
          { fetcher: async url => requests.push(url) }
        );
        assert.deepEqual(result.failures, ['pair-unverified']);
        assert.deepEqual(requests, []);
      }
    }
  );
}

for (const [url, status, code, failure] of [
  [site + '/bug-reports', 404, 'missing', 'direct-report'],
  [site + '/bug-reports/receipt', 200, 'accepted', 'direct-receipt'],
  [alias + '/api/bug-reports/receipt', 502, 'unavailable', 'alias-receipt'],
  [
    immutable + '/api/bug-reports/receipt',
    400,
    'invalid-input',
    'immutable-receipt',
  ],
]) {
  test('fails closed with sanitized evidence for ' + failure, async () => {
    const result = await runStagingSmoke(
      expected,
      browserFixture().browserTypes,
      {
        fetcher: (request, options) =>
          request === url
            ? Response.json({ code, details: 'private response' }, { status })
            : configFetcher()(request, options),
      }
    );
    assert.equal(result.status, 'failed');
    assert.deepEqual(result.failures, [failure]);
    assert.ok(!JSON.stringify(result).includes('private response'));
  });
}

test('pre-alias acceptance fails if the immutable identity changes after browsing', async () => {
  let reads = 0;
  const result = await runImmutableStagingSmoke(
    expected,
    browserFixture().browserTypes,
    {
      fetcher: (url, options) => {
        if (url === immutable + '/.well-known/e2e-config.json' && ++reads === 2)
          return Response.json({ ...pair.web, deploymentId: 'dpl_other' });
        return configFetcher()(url, options);
      },
    }
  );
  assert.equal(result.status, 'failed');
  assert.deepEqual(result.failures, ['pair-or-configuration-changed']);
});

test('pre-alias configuration drift blocks every POST and browser case', async () => {
  const posts = [];
  const result = await runImmutableStagingSmoke(
    expected,
    browserFixture().browserTypes,
    {
      fetcher: (url, options) => {
        if (options.method === 'POST') posts.push(url);
        return configFetcher({ debugAuth: true })(url, options);
      },
    }
  );
  assert.deepEqual(result.failures, ['configuration-drift']);
  assert.deepEqual(result.checks, []);
  assert.deepEqual(posts, []);
});
