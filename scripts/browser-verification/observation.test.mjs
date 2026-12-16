import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admitEvent,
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
  deploymentActor: '42',
};
test('only the configured publisher and current staging alias are admitted', () => {
  assert.deepEqual(admitEvent(event), {
    id: 'staging-12',
    revision,
    kind: 'staging',
    generation: 12,
  });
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
