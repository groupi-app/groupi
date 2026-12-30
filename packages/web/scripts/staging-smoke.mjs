import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  checkStaging,
  checkStagingBackend,
  checkStagingWeb,
} from '../../../scripts/staging-readiness.mjs';

const engines = ['chromium', 'firefox', 'webkit'];
const sessionPath = '/api/auth/get-session';
const timeout = 10000;
const publicQuery = 'auth/queries:getCurrentUser';
const anonymousQueries = new Set([
  publicQuery,
  'notifications/queries:getUnreadNotificationCount',
  'friends/queries:getPendingRequests',
]);
const syncProtocolVersion = '1.31.4';
const allowedAuthPaths = [sessionPath, '/api/auth/convex/token'];
const requiredSettings = ['auth', 'discordOAuth', 'googleOAuth'];

async function readJson(fetcher, url) {
  const response = await fetcher(url, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok || response.redirected) throw new Error();
  return response.json();
}

function webTargets(pair, immutableOnly) {
  const immutable = 'https://' + pair.web.deploymentHost;
  return immutableOnly ? { immutable } : { alias: pair.alias, immutable };
}

export async function verifyConfiguration(
  pair,
  expected,
  fetcher,
  targets = webTargets(pair, false)
) {
  const { alias, web } = pair;
  const policy = expected.smoke;
  if (
    policy?.passkeyRpId !== new URL(alias).hostname ||
    typeof policy?.emailDelivery !== 'boolean' ||
    typeof policy?.discordDelivery !== 'boolean'
  )
    return false;
  const metadata = await readJson(
    fetcher,
    web.convexSiteUrl + '/.well-known/staging-identity'
  );
  const config = metadata.configuration;
  if (
    !(
      metadata.commit === pair.backend.commit &&
      metadata.fingerprint === pair.backend.fingerprint &&
      metadata.origin === pair.backend.origin &&
      metadata.environment === 'staging' &&
      config?.authOrigin === alias &&
      config.passkeyRpId === policy.passkeyRpId &&
      config.fixtureWrites === false &&
      config.captureMode === false &&
      config.debugAuth === false &&
      config.emailDelivery === policy.emailDelivery &&
      config.discordDelivery === policy.discordDelivery &&
      requiredSettings.every(key => config.required?.[key] === true)
    )
  )
    return false;

  for (const origin of Object.values(targets)) {
    const settings = await readJson(fetcher, origin + '/api/auth/e2e-login');
    if (settings.testAuthentication !== false) return false;
  }
  return true;
}

function allowSocketMessage(raw) {
  const message = JSON.parse(raw);
  switch (message.type) {
    case 'Connect':
      return typeof message.sessionId === 'string';
    case 'Authenticate':
      return message.tokenType === 'None' && !Object.hasOwn(message, 'value');
    case 'ModifyQuerySet':
      return (
        Array.isArray(message.modifications) &&
        message.modifications.every(
          change =>
            change.type === 'Remove' ||
            (change.type === 'Add' &&
              anonymousQueries.has(change.udfPath) &&
              change.componentPath === undefined &&
              Array.isArray(change.args) &&
              change.args.length === 1 &&
              change.args[0] !== null &&
              typeof change.args[0] === 'object' &&
              !Array.isArray(change.args[0]) &&
              Object.keys(change.args[0]).length === 0)
        )
      );
    default:
      return false;
  }
}

function allowRequest(request, origin) {
  const url = new URL(request.url());
  if (url.origin !== origin || !['GET', 'HEAD'].includes(request.method()))
    return false;
  if (['/', '/sign-in', '/report-bug'].includes(url.pathname)) return true;
  if (allowedAuthPaths.includes(url.pathname)) return !url.search;
  if (url.pathname === '/_next/image') {
    const source = url.searchParams.get('url');
    return source?.startsWith('/') && !/^\/[\/\\]/.test(source);
  }
  return (
    url.pathname.startsWith('/_next/static/') ||
    (/\.(?:css|js|png|jpe?g|webp|avif|gif|svg|ico|woff2?)$/i.test(
      url.pathname
    ) &&
      !url.pathname.startsWith('/api/'))
  );
}

async function checkBrowserTarget(browser, origin, pair, checked) {
  const failures = new Set();
  let context;
  let containedTelemetry = 0;
  try {
    context = await browser.newContext({ serviceWorkers: 'block' });
    await context.addInitScript(() => {
      delete Navigator.prototype.serviceWorker;
    });
    let scriptLoaded = false;
    const wsOrigin = pair.web.convexUrl.replace(/^https:/, 'wss:');
    await context.routeWebSocket('**/*', socket => {
      const url = new URL(socket.url());
      if (
        url.origin !== wsOrigin ||
        !/^\/api\/[\d.]+\/sync$/.test(url.pathname) ||
        url.search
      ) {
        failures.add('socket-origin');
        return socket.close();
      }
      const server = socket.connectToServer();
      socket.onMessage(raw => {
        try {
          if (allowSocketMessage(raw)) return server.send(raw);
        } catch {
          // Malformed frames are treated as prohibited messages.
        }
        failures.add('socket-write-blocked');
        return socket.close();
      });
    });

    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const type = request.resourceType();
      if (
        url.origin === origin &&
        url.pathname === '/monitoring' &&
        !request.isNavigationRequest() &&
        request.method() === 'POST'
      ) {
        await route.fulfill({ status: 204 });
        containedTelemetry++;
        return;
      }
      if (!allowRequest(request, origin)) {
        if (
          !['GET', 'HEAD'].includes(request.method()) &&
          (url.origin === origin ||
            url.hostname.endsWith('.convex.cloud') ||
            url.hostname.endsWith('.convex.site'))
        )
          failures.add('http-write-blocked');
        if (
          request.isNavigationRequest() ||
          (url.origin !== origin &&
            (url.hostname.endsWith('.convex.cloud') ||
              url.hostname.endsWith('.convex.site')))
        )
          failures.add('http-origin');
        return route.abort();
      }
      try {
        const response = await route.fetch({ maxRedirects: 0, timeout });
        const status = response.status();
        if (status >= 300 && status < 400) {
          failures.add('http-redirect');
          return route.abort();
        }
        if (
          status >= 400 &&
          ['document', 'script', 'stylesheet', 'image', 'font'].includes(type)
        )
          failures.add('asset-or-document');
        if (status >= 200 && status < 300) {
          if (type === 'script' && url.pathname.startsWith('/_next/static/'))
            scriptLoaded = true;
        }
        const headers = response.headers();
        delete headers['set-cookie'];
        await route.fulfill({ response, headers });
      } catch {
        failures.add('http-unavailable');
        await route.abort();
      }
    });

    const page = await context.newPage();
    page.on('pageerror', () => failures.add('javascript-error'));
    page.on('console', message => {
      if (
        message.type() === 'error' &&
        !/^Failed to load resource|^Loading failed for the/.test(message.text())
      )
        failures.add('javascript-error');
    });
    await page.goto(origin, { timeout });
    await page
      .getByRole('heading', { name: /Spend less time planning/ })
      .waitFor({ timeout });
    await page
      .getByRole('link', { name: 'Sign In', exact: true })
      .first()
      .click({ timeout });
    await page.waitForURL(origin + '/sign-in', { timeout });
    await page
      .getByRole('heading', { name: 'Welcome back' })
      .waitFor({ timeout });
    const identifier = page.getByRole('textbox', { name: 'Email or username' });
    const submit = page.getByRole('button', { name: 'Continue with email' });
    await identifier.waitFor({ timeout });
    await submit.waitFor({ timeout });
    await submit.focus({ timeout });
    if (!(await submit.evaluate(button => button === document.activeElement)))
      failures.add('sign-in-control');

    const authAvailable = await page
      .evaluate(async path => {
        const response = await fetch(path, {
          cache: 'no-store',
          credentials: 'omit',
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        });
        return response.ok && (await response.json()) === null;
      }, sessionPath)
      .catch(() => false);
    if (!authAvailable) failures.add('auth-unavailable');
    const imageLoaded = await page
      .evaluate(async () => {
        const image = new Image();
        image.src = '/groupi.svg';
        await image.decode();
        return image.naturalWidth > 0;
      })
      .catch(() => false);
    if (!scriptLoaded || !imageLoaded) failures.add('assets-missing');
    const queryWorked = await page
      .evaluate(
        ({ wsOrigin, publicQuery, syncProtocolVersion }) =>
          new Promise(resolve => {
            // Probe the pinned Convex client wire protocol through the browser.
            const socket = new WebSocket(
              wsOrigin + '/api/' + syncProtocolVersion + '/sync'
            );
            const done = result => {
              clearTimeout(timer);
              socket.close();
              resolve(result);
            };
            const timer = setTimeout(() => done(false), 8000);
            socket.onerror = () => done(false);
            socket.onclose = () => done(false);
            socket.onopen = () => {
              socket.send(
                JSON.stringify({
                  type: 'Connect',
                  sessionId: crypto.randomUUID(),
                  connectionCount: 0,
                  lastCloseReason: null,
                  clientTs: Date.now(),
                })
              );
              socket.send(
                JSON.stringify({
                  type: 'ModifyQuerySet',
                  baseVersion: 0,
                  newVersion: 1,
                  modifications: [
                    {
                      type: 'Add',
                      queryId: 0,
                      udfPath: publicQuery,
                      args: [{}],
                    },
                  ],
                })
              );
            };
            socket.onmessage = ({ data }) => {
              const { type, modifications } = JSON.parse(data);
              if (type === 'Transition') {
                const result = modifications.find(
                  change => change.queryId === 0
                );
                if (result)
                  done(result.type === 'QueryUpdated' && result.value === null);
              }
            };
          }),
        { wsOrigin, publicQuery, syncProtocolVersion }
      )
      .catch(() => false);
    if (!queryWorked) failures.add('public-query-unavailable');

    await page.goto(origin + '/report-bug', { timeout });
    await page
      .getByRole('heading', { name: 'Report a bug', exact: true })
      .waitFor({ timeout });
    await page
      .getByRole('textbox', { name: 'What happened?', exact: true })
      .waitFor({ timeout });
    await page
      .getByRole('button', { name: 'Send report', exact: true })
      .waitFor({ timeout });
  } catch {
    failures.add('browser-journey');
  } finally {
    await context?.close().catch(() => failures.add('browser-close'));
  }
  return {
    ...checked,
    status: failures.size ? 'failed' : 'passed',
    failures: [...failures].sort(),
    containedTelemetry,
  };
}

// Keep POST outside the browser allowlist. Neither the page nor caller can
// supply a submission ID, proxy credentials, or an arbitrary destination.
async function checkBugRoutes(pair, targets, fetcher) {
  const direct = pair.web.convexSiteUrl + '/bug-reports';
  const probes = [
    ['direct-report', direct, 403],
    ['direct-receipt', direct + '/receipt', 403],
    ...Object.entries(targets).map(([target, origin]) => [
      target + '-receipt',
      origin + '/api/bug-reports/receipt',
      400,
    ]),
  ];
  const failures = [];
  for (const [name, url, status] of probes) {
    try {
      const response = await fetcher(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeout),
      });
      if (
        response.redirected ||
        (response.url && response.url !== url) ||
        response.status !== status ||
        (status === 400 &&
          (await response.json()).code !== 'invalid-submission-id')
      )
        failures.push(name);
    } catch {
      failures.push(name);
    }
  }
  return failures;
}

async function checkImmutablePair({ web, backend }, probes, { compatible }) {
  const matches = compatible
    ? await compatible(web, backend)
    : web.commit === backend.commit && web.fingerprint === backend.fingerprint;
  if (matches !== true) throw new Error('Incompatible staging pair');
  return {
    status: 'verified',
    // Auth and passkeys stay bound to TEST even before routing changes.
    alias: 'https://test.groupi.gg',
    web: await checkStagingWeb(web, probes),
    backend: await checkStagingBackend(backend, probes),
  };
}

export function runImmutableStagingSmoke(expected, browserTypes, options) {
  return runSmoke(expected, browserTypes, options, true);
}

export function runStagingSmoke(expected, browserTypes, options) {
  return runSmoke(expected, browserTypes, options, false);
}

async function runSmoke(
  expected,
  browserTypes,
  { fetcher = fetch, compatible } = {},
  immutableOnly
) {
  const checkPair = immutableOnly ? checkImmutablePair : checkStaging;
  const failures = [];
  const checks = [];
  let pair;
  try {
    pair = await checkPair(expected, { fetcher }, { compatible });
    if (pair.status !== 'verified') throw new Error();
  } catch {
    failures.push('pair-unverified');
  }

  if (pair && !failures.length) {
    const targets = webTargets(pair, immutableOnly);
    const configurationVerified = await verifyConfiguration(
      pair,
      expected,
      fetcher,
      targets
    ).catch(() => false);
    if (!configurationVerified) failures.push('configuration-drift');
    else {
      failures.push(...(await checkBugRoutes(pair, targets, fetcher)));
      for (const engine of engines) {
        let browser;
        try {
          browser = await browserTypes[engine].launch({ timeout });
          for (const [target, origin] of Object.entries(targets))
            checks.push(
              await checkBrowserTarget(browser, origin, pair, {
                engine,
                target,
              })
            );
        } catch {
          failures.push(engine + '-unavailable');
        } finally {
          await browser?.close().catch(() => failures.push(engine + '-close'));
        }
      }

      try {
        const current = await checkPair(
          expected,
          { fetcher, wait: async () => {} },
          { compatible }
        );
        if (
          current.status !== 'verified' ||
          !(await verifyConfiguration(current, expected, fetcher, targets))
        )
          throw new Error();
      } catch {
        failures.push('pair-or-configuration-changed');
      }
    }
  }

  return {
    version: 1,
    status:
      failures.length || checks.some(check => check.status !== 'passed')
        ? 'failed'
        : 'passed',
    signedInBehavior: 'unverified',
    failures,
    checks,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const expected = JSON.parse(readFileSync(process.argv[2], 'utf8'));
    const browserTypes = await import('@playwright/test');
    const result = await runStagingSmoke(expected, browserTypes);
    console.log(JSON.stringify(result));
    if (result.status !== 'passed') process.exitCode = 1;
  } catch {
    console.error(
      'Staging smoke requires trusted expected identity and configuration, and installed Playwright'
    );
    process.exitCode = 1;
  }
}
