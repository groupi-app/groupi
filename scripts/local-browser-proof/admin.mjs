import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';

const compress = promisify(brotliCompress);
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

let endpoint = 'setup';
let status = 'unavailable';
let transport = 'pending';
let startedAt = Date.now();
process.on('uncaughtException', error => {
  const reason =
    error.name === 'TimeoutError'
      ? 'timeout'
      : error.name === 'TypeError'
        ? 'transport'
        : 'protocol';
  const cause = error.cause?.code;
  const knownCodes = ['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET'];
  if (knownCodes.includes(cause)) transport = cause;
  // Endpoint names are supervisor literals. Keep request and response data out
  // of CI logs, including arbitrary error text from Convex or candidate code.
  process.stderr.write(
    'Local Convex admin failed: ' +
      endpoint +
      ' (' +
      status +
      ', ' +
      reason +
      '/' +
      transport +
      ', ' +
      Math.round((Date.now() - startedAt) / 1000) +
      's)\n'
  );
  process.exitCode = 1;
});

const key = process.env.CONVEX_SELF_HOSTED_ADMIN_KEY;
if (!key) throw new Error('Local admin authorization is missing');

async function post(
  path,
  data,
  { compressed = false, timeoutMs = 30_000 } = {}
) {
  endpoint = path;
  status = 'unavailable';
  transport = 'preparing';
  const json = JSON.stringify(data);
  let body = json;
  if (compressed) {
    const beforeCompression = Date.now();
    // Use the same text Brotli settings as the pinned Convex CLI.
    body = await compress(json, {
      params: {
        [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
        [constants.BROTLI_PARAM_QUALITY]: 4,
      },
    });
    process.stderr.write(
      endpoint +
        ' compressed ' +
        Buffer.byteLength(json) +
        ' bytes to ' +
        body.byteLength +
        ' bytes in ' +
        (Date.now() - beforeCompression) +
        'ms\n'
    );
  }
  transport = 'fetch';
  startedAt = Date.now();
  const response = await fetch('http://127.0.0.1:3210' + path, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Authorization: 'Convex ' + key,
      'Content-Type': 'application/json',
      'Convex-Client':
        path === '/api/function' ? 'npm-1.43.0' : 'npm-cli-1.43.0',
      traceparent:
        '00-' +
        randomBytes(16).toString('hex') +
        '-' +
        randomBytes(8).toString('hex') +
        '-01',
      ...(compressed ? { 'Content-Encoding': 'br' } : {}),
    },
    body,
  });
  status = String(response.status);
  if (!response.ok) {
    // Never log backend messages. Classify startup failures in the isolated
    // image separately from browser failures without echoing candidate data.
    if (path === '/api/deploy2/start_push' && response.status === 400) {
      const reason = await response.text();
      if (/\bsharp\b|libvips/i.test(reason)) transport = 'sharp-load';
      else if (/bugReports\//.test(reason)) transport = 'report-module';
      else if (/schema/i.test(reason)) transport = 'schema';
      else if (/node\.js|node executor/i.test(reason))
        transport = 'node-runtime';
    }
    throw new Error(
      path + ' rejected the proof request (' + response.status + ')'
    );
  }
  const responseBody = await response.text();
  return responseBody ? JSON.parse(responseBody) : null;
}

async function captureProof(request) {
  // HTTP health can precede query readiness. Keep all probes inside the
  // supervisor's 30s limit and never replay a mutation or a returned proof.
  for (let attempt = 1; ; attempt++) {
    try {
      return await post('/api/function', request, { timeoutMs: 8000 });
    } catch (error) {
      const transient =
        ['502', '503', '504'].includes(status) ||
        error.name === 'TimeoutError' ||
        ['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET'].includes(
          error.cause?.code
        );
      if (!transient || attempt >= 3) throw error;
      await delay(500 * attempt);
    }
  }
}

async function run(path, args) {
  const request = { path, args, format: 'convex_encoded_json' };
  const result =
    path === 'deliveryCapture/queries:proof'
      ? await captureProof(request)
      : await post('/api/function', request);
  if (result.status !== 'success')
    throw new Error('Local proof function failed');
  return result.value;
}

const [operation, name, args] = process.argv.slice(1);
switch (operation) {
  case 'environment':
    await post('/api/update_environment_variables', {
      changes: [
        { name: 'SITE_URL', value: 'http://localhost:3000' },
        { name: 'E2E_TESTING', value: 'true' },
        { name: 'BETTER_AUTH_SECRET', value: process.env.BETTER_AUTH_SECRET },
        { name: 'E2E_FIXTURE_KEY', value: process.env.E2E_FIXTURE_KEY },
        { name: 'GROUPI_TEST_DELIVERY_MODE', value: 'capture' },
        { name: 'GROUPI_TEST_RUN_ID', value: name },
        { name: 'GROUPI_TEST_RUN_EXPIRES_AT', value: args },
      ],
    });
    break;
  case 'push': {
    const bundle = JSON.parse(readFileSync(0, 'utf8'));
    if (
      bundle.adminKey !== 'groupi-bundle-placeholder' ||
      bundle.dryRun ||
      bundle.forCodegen ||
      bundle.nodeDependencies?.length !== 0
    )
      throw new Error('Unexpected offline bundle shape');
    const startPush = await post(
      '/api/deploy2/start_push',
      { ...bundle, adminKey: key },
      { compressed: true, timeoutMs: 180_000 }
    );
    let status;
    do {
      status = await post('/api/deploy2/wait_for_schema', {
        adminKey: key,
        schemaChange: startPush.schemaChange,
        timeoutMs: 5000,
        dryRun: false,
      });
    } while (status.type === 'inProgress');
    if (status.type !== 'complete')
      throw new Error('Local schema validation failed');
    await post(
      '/api/deploy2/finish_push',
      {
        adminKey: key,
        startPush,
        dryRun: false,
        message: null,
      },
      { compressed: true, timeoutMs: 180_000 }
    );
    break;
  }
  case 'run':
    console.log(JSON.stringify(await run(name, JSON.parse(args))));
    break;
  case 'cleanup-fixtures': {
    const cursors = new Set();
    let confirmed = true;
    let cursor = null;
    do {
      const page = await run('e2e/mutations:cleanupFixtureRun', {
        runId: name,
        fixtureKey: process.env.E2E_FIXTURE_KEY,
        cursor,
      });
      if (
        page.unconfirmedAttemptIds.length ||
        !page.receipts.every(
          receipt =>
            receipt.runId === name &&
            receipt.success === true &&
            Number.isFinite(receipt.retiredAt)
        )
      ) {
        confirmed = false;
      }
      cursor = page.nextCursor;
      if (cursors.has(cursor))
        throw new Error('Fixture cleanup cursor repeated');
      cursors.add(cursor);
    } while (cursor !== null);
    if (!confirmed) throw new Error('Fixture cleanup was incomplete');
    break;
  }
  case 'cleanup-delivery': {
    while (true) {
      const page = await run('deliveryCapture/mutations:retire', {
        runId: name,
      });
      if (page.complete === true) break;
      if (page.complete !== false || !(page.removed > 0))
        throw new Error('Delivery cleanup was incomplete');
    }
    break;
  }
  default:
    throw new Error('Unknown local admin operation');
}
