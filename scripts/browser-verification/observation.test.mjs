import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admitEvent,
  resolveEvent,
  readStagingManifest,
  assessBrowser,
  assessHarnessRun,
  reportStatus,
  qualifyingStreak,
} from './observation.mjs';

const revision = 'a'.repeat(40);
const staging = {
  deployment: {
    id: 12,
    sha: revision,
    ref: 'test',
    environment: 'Preview',
    production_environment: false,
    transient_environment: false,
    creator: { id: 42 },
  },
  deployment_status: {
    state: 'success',
    environment_url: 'https://test.groupi.gg',
    creator: { id: 42 },
  },
};
const event = {
  name: 'deployment_status',
  payload: staging,
  stagingSha: revision,
  manifest: {
    branch: 'test',
    environment: 'preview',
    commit: revision,
    convexUrl: 'https://zany-rooster-824.convex.cloud',
  },
  deploymentActor: '42',
};
test('only the configured publisher and current staging alias are admitted', () => {
  assert.deepEqual(admitEvent(event), {
    id: 'staging-12',
    revision,
    kind: 'staging',
    generation: 12,
  });
  assert.equal(admitEvent({ ...event, manifest: undefined }), null);
  assert.equal(admitEvent({ ...event, deploymentActor: '1' }), null);
  assert.equal(admitEvent({ ...event, stagingSha: 'b'.repeat(40) }), null);
  assert.equal(
    admitEvent({
      ...event,
      payload: {
        ...staging,
        deployment_status: {
          ...staging.deployment_status,
          environment_url: 'https://disposable.vercel.app',
        },
      },
    }),
    null
  );
  const candidate = {
    name: 'workflow_dispatch',
    payload: { inputs: { revision } },
    dispatchId: '10',
    ref: 'refs/heads/main',
    isTrustedRevision: true,
  };
  assert.equal(admitEvent(candidate).revision, revision);
  assert.equal(admitEvent({ ...candidate, isTrustedRevision: false }), null);
});

const browserResult = (status, results) => ({
  errors: [],
  suites: [
    {
      specs: [
        {
          file: 'specs/auth/sign-in.spec.ts',
          line: 12,
          tests: [{ status, projectName: 'webkit', results }],
          title: 'https://example.test?token=super-secret',
        },
      ],
    },
  ],
});
test('browser diagnostics use allowlisted fields and retain retry evidence', () => {
  const result = assessBrowser(
    'webkit',
    browserResult('flaky', [
      { retry: 0, status: 'failed', error: { message: 'super-secret' } },
      { retry: 1, status: 'passed' },
    ])
  );
  assert.equal(result.status, 'flaky');
  assert.deepEqual(result.cases[0].attempts, ['failed', 'passed']);
  assert.doesNotMatch(JSON.stringify(result), /super-secret|example\.test/);
  assert.equal(
    assessBrowser('webkit', { errors: ['super-secret'] }).status,
    'infrastructure'
  );
});
test('an expired or unknown exception fails while an approved skip is reported', () => {
  const raw = browserResult('skipped', [{ retry: 0, status: 'skipped' }]);
  raw.suites[0].specs.push(
    browserResult('expected', [{ retry: 0, status: 'passed' }]).suites[0]
      .specs[0]
  );
  const [entry] = assessBrowser('webkit', raw).cases;
  assert.equal(assessBrowser('webkit', raw).status, 'unexpected-skip');
  const exception = {
    reason: 'Unsupported keyboard path',
    issue: 512,
    reviewDate: '2026-12-17',
    alternative: 'Chromium and Firefox',
  };
  const registry = { [entry.key]: exception };
  assert.equal(
    assessBrowser('webkit', raw, registry, '2026-12-16').cases[0].exception
      .issue,
    512
  );
  assert.equal(
    assessBrowser('webkit', raw, registry, '2026-12-18').status,
    'unexpected-skip'
  );
});
test('cleanup and isolation take priority and only distinct clean staging revisions count', () => {
  const complete = {
    cleanup: { status: 'confirmed' },
    isolation: true,
    environment: 'verified',
    browsers: ['chromium', 'firefox', 'webkit'].map(browser => ({
      browser,
      status: 'clean',
    })),
  };
  assert.equal(reportStatus(complete), 'clean');
  assert.equal(reportStatus({ ...complete, canceled: true }), 'canceled');
  for (const status of ['unexpected-skip', 'product-failure', 'flaky']) {
    assert.equal(
      reportStatus({ ...complete, canceled: true, browsers: [{ status }] }),
      status
    );
  }
  assert.equal(
    reportStatus({ ...complete, cleanup: null, canceled: true }),
    'cleanup-failed'
  );
  assert.equal(
    reportStatus({ ...complete, isolation: false }),
    'isolation-failure'
  );
  assert.equal(
    reportStatus({ ...complete, environment: 'setup-failed' }),
    'infrastructure'
  );
  const first = { revision, kind: 'staging', status: 'clean' };
  assert.equal(
    qualifyingStreak([first, first, { ...first, kind: 'candidate' }]),
    1
  );
  for (const status of ['canceled', 'infrastructure']) {
    assert.equal(
      qualifyingStreak([first, { ...first, revision: 'b'.repeat(40), status }]),
      1
    );
  }
  for (const status of [
    'flaky',
    'unexpected-skip',
    'product-failure',
    'isolation-failure',
    'cleanup-failed',
  ]) {
    assert.equal(
      qualifyingStreak([first, { ...first, revision: 'b'.repeat(40), status }]),
      0
    );
  }
});

test('a clean browser run must cover the complete trusted inventory and exit successfully', () => {
  const passed = browserResult('expected', [{ retry: 0, status: 'passed' }]);
  const listed = structuredClone(passed);
  const spec = listed.suites[0].specs[0];
  listed.suites[0].specs.push({ ...spec, title: 'Another required journey' });
  const full = structuredClone(passed);
  full.suites[0].specs.push({
    ...full.suites[0].specs[0],
    title: 'Another required journey',
  });
  for (const [report, exitCode, status] of [
    [full, 0, 'clean'],
    [passed, 0, 'infrastructure'],
    [full, 1, 'infrastructure'],
  ]) {
    assert.equal(
      assessHarnessRun('webkit', { inventory: listed, report, exitCode })
        .status,
      status
    );
  }
  const failed = browserResult('unexpected', [{ retry: 0, status: 'failed' }]);
  assert.equal(
    assessHarnessRun('webkit', {
      inventory: listed,
      report: failed,
      exitCode: 1,
    }).status,
    'product-failure'
  );
});

test('generated Vercel status must match the deployment behind the staging alias', async () => {
  const host = 'groupi-2sexhbkmq-theias-stuff.vercel.app';
  const payload = {
    deployment: { ...staging.deployment, ref: revision },
    deployment_status: {
      ...staging.deployment_status,
      environment_url: 'https://' + host,
    },
  };
  const manifest = {
    branch: 'test',
    environment: 'preview',
    commit: revision,
    convexUrl: 'https://zany-rooster-824.convex.cloud',
    deploymentHost: host,
  };
  const evidence = await readStagingManifest(async (url, options) => {
    assert.equal(url, 'https://test.groupi.gg/.well-known/e2e-config.json');
    assert.equal(options.redirect, 'error');
    return Response.json(manifest);
  });
  await assert.rejects(
    readStagingManifest(async () => new Response(null, { status: 404 }))
  );
  const input = { ...event, payload, manifest: evidence };
  assert.equal(admitEvent(input)?.revision, revision);
  assert.equal(admitEvent({ ...input, stagingSha: 'b'.repeat(40) }), null);
  assert.equal(admitEvent({ ...input, deploymentActor: '12' }), null);
  for (const patch of [
    { branch: 'main' },
    { environment: 'production' },
    { commit: 'b'.repeat(40) },
    { convexUrl: 'https://wrong.convex.cloud' },
    { deploymentHost: undefined },
    { deploymentHost: 'groupi-another-theias-stuff.vercel.app' },
  ])
    assert.equal(
      admitEvent({ ...input, manifest: { ...manifest, ...patch } }),
      null
    );
  for (const environment_url of [
    'https://disposable.vercel.app',
    'https://' + host + '/path',
    'https://' + host + '.evil.example',
    'http://' + host,
  ]) {
    assert.equal(
      admitEvent({
        ...input,
        payload: {
          ...payload,
          deployment_status: { ...payload.deployment_status, environment_url },
        },
      }),
      null
    );
  }
  for (const patch of [{ production_environment: true }, { ref: 'main' }]) {
    assert.equal(
      admitEvent({
        ...input,
        payload: {
          ...payload,
          deployment: { ...payload.deployment, ...patch },
        },
      }),
      null
    );
  }
  assert.equal(
    admitEvent({
      ...input,
      payload: {
        ...payload,
        deployment_status: {
          ...payload.deployment_status,
          creator: { id: 77 },
        },
      },
    }),
    null
  );
  assert.equal(admitEvent({ ...input, manifest: undefined }), null);
  assert.equal(
    admitEvent({ ...input, manifest: undefined, isRecorded: () => true })
      ?.revision,
    revision
  );
});

test('staging waits for alias propagation and fails closed on persistent drift', async () => {
  let calls = 0;
  const read = async () => {
    calls++;
    if (calls === 1) throw new Error('temporary outage');
    if (calls === 2) return { ...event.manifest, commit: 'b'.repeat(40) };
    return event.manifest;
  };
  const wait = async () => {};
  assert.equal((await resolveEvent(event, read, wait)).revision, revision);
  assert.equal(calls, 3);
  assert.equal(
    await resolveEvent({ ...event, stagingSha: 'b'.repeat(40) }, read, wait),
    null
  );
  assert.equal(
    (await resolveEvent({ ...event, isRecorded: () => true }, read, wait))
      .revision,
    revision
  );
  assert.equal(calls, 3);
  await assert.rejects(
    resolveEvent(
      event,
      async () => {
        calls++;
        return null;
      },
      wait
    ),
    /alias did not confirm/
  );
  assert.equal(calls, 8);
});
