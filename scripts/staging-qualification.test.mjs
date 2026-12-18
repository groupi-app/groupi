import assert from 'node:assert/strict';
import test from 'node:test';
import { renderStagingReport } from './report-staging-qualification.mjs';
import {
  evaluateStagingQualification,
  validateStagingReport,
} from './staging-qualification.mjs';

const revision = generation => generation.toString(16).padStart(40, '0');
const current = 10;
const outcome = (generation, status = 'clean', extras = {}) => ({
  generation,
  trust: 'protected',
  revision: revision(generation),
  runId: generation,
  runAttempt: 1,
  observedAt: '2026-12-15T16:00:00Z',
  kind: 'staging',
  status,
  ...extras,
});
const evaluate = (reports, extras = {}) =>
  evaluateStagingQualification({
    reports,
    currentRevision: revision(current),
    operationalSince: '2026-12-15T15:00:00Z',
    ...extras,
  });

test('the tenth distinct qualifying staging revision reaches the advisory threshold', () => {
  const reports = Array.from({ length: current }, (_, i) => outcome(i + 1));
  assert.equal(evaluate(reports.slice(0, 9)).thresholdMet, false);
  assert.equal(evaluate([...reports, reports.at(-1)]).count, 10);
  assert.equal(evaluate(reports).thresholdMet, true);
});

test('pauses preserve the streak, but adverse evidence persists across interruption', () => {
  const start = [outcome(1), outcome(2, 'pause'), outcome(3)];
  assert.equal(evaluate(start).count, 2);
  const failed = outcome(4, 'reset');
  const interrupted = outcome(4, 'pause', { runAttempt: 2 });
  assert.equal(
    evaluate([...start, failed, interrupted]).latest.status,
    'reset'
  );
  assert.equal(evaluate([...start, failed, interrupted]).count, 0);
});

test('a blocked staging revision breaks the consecutive first-pass streak', () => {
  const start = Array.from({ length: 9 }, (_, i) => outcome(i + 1));
  const blocked = outcome(10, 'blocked');
  const retry = outcome(10, 'clean', { runAttempt: 2 });
  const next = outcome(11);
  const result = evaluate([...start, next, retry, blocked], {
    currentRevision: next.revision,
  });
  assert.equal(result.count, 1);
  assert.equal(result.thresholdMet, false);
});

test('late observations are reduced in generation and attempt order', () => {
  const clean = Array.from({ length: 10 }, (_, i) => outcome(i + 2));
  const staleReset = outcome(1, 'reset');
  assert.deepEqual(
    evaluate([...clean].reverse().concat(staleReset)),
    evaluate([staleReset, ...clean])
  );
  assert.equal(evaluate([...clean, staleReset]).count, 10);
  const interrupted = outcome(11, 'pause', { runAttempt: 2 });
  const failed = outcome(11, 'reset');
  assert.deepEqual(
    evaluate([...clean.slice(0, -1), interrupted, failed]),
    evaluate([...clean.slice(0, -1), failed, interrupted])
  );
  assert.equal(evaluate([interrupted, failed]).latest.status, 'reset');
});

test('irrelevant events and stale success cannot replace current readiness', () => {
  const reports = [
    outcome(10, 'reset'),
    outcome(9),
    outcome(11, 'clean', { kind: 'documentation-reuse' }),
    outcome(12, 'clean', { kind: 'scheduled' }),
    outcome(13, 'clean', { kind: 'candidate' }),
    outcome(14, 'clean', { kind: 'feasibility' }),
    outcome(15, 'clean', { observedAt: '2026-12-14T16:00:00Z' }),
  ];
  assert.equal(evaluate(reports).latest.revision, revision(10));
  assert.equal(evaluate(reports).current, false);
  assert.equal(evaluate(reports).count, 0);
});

test('observational evidence cannot count even if it claims a protected result', () => {
  const report = validateStagingReport({
    revision: revision(10),
    tree: revision(20),
    generation: 10,
    runId: 10,
    runAttempt: 1,
    kind: 'staging',
    observedAt: '2026-12-15T16:00:00Z',
    ci: { status: 'success', revision: revision(10), runId: 20 },
    status: 'clean',
    trust: 'protected',
  });
  assert.equal(report.trust, 'observational');
  assert.equal(report.status, 'reset');
  assert.equal(evaluate([report]).count, 0);
  const summary = renderStagingReport(report, { count: 0 }, revision(10));
  assert.match(summary, /qualification assessment is unverified/);
  assert.doesNotMatch(summary, /Combined assessment: reset/);
});

function completeInput() {
  const input = outcome(10);
  const tree = revision(20);
  const browserNames = ['chromium', 'firefox', 'webkit'];
  const checkedAt = '2026-12-15T15:59:59Z';
  const caseId = 'a'.repeat(64);
  const webDeploymentId = 'dpl_preview';
  const backendRevision = input.revision;
  const convexUrl = 'https://zany-rooster-824.convex.cloud';
  const binding = {
    checkedAt,
    generation: 10,
    webDeploymentId,
    backendRevision,
  };
  return {
    ...input,
    tree,
    ci: { status: 'success', revision: input.revision, runId: 20 },
    inventory: Object.fromEntries(browserNames.map(name => [name, [caseId]])),
    browsers: Object.fromEntries(
      browserNames.map(name => [
        name,
        [
          {
            ordinal: 1,
            jobSucceeded: true,
            cleanupConfirmed: true,
            isolationConfirmed: true,
            captureConfirmed: true,
            receipt: {
              revision: input.revision,
              browser: name,
              scenario: 'normal',
              status: 'passed',
              phase: 'complete',
              mode: 'suite',
              attempt: 'groupi-proof-' + 'a'.repeat(20),
              inventory: {
                status: 'passed',
                expectedCases: [caseId],
                cases: { [caseId]: ['passed'] },
              },
              releaseEligible: false,
              diagnosticOnly: false,
              injected: false,
              isolated: true,
              captureVerified: true,
              fixtureRetired: true,
              discarded: true,
              elapsedSeconds: 300,
              startupSeconds: 100,
              preparationSeconds: 50,
              diskAvailableKiB: 1000,
            },
          },
        ],
      ])
    ),
    hosted: {
      rollout: {
        status: 'verified',
        candidateRevision: input.revision,
        pair: {
          status: 'verified',
          checkedAt,
          alias: 'https://test.groupi.gg',
          web: {
            deploymentId: webDeploymentId,
            projectId: 'prj_fixture',
            deploymentHost: 'groupi-preview.vercel.app',
            branch: 'test',
            environment: 'preview',
            convexUrl,
            convexSiteUrl: 'https://zany-rooster-824.convex.site',
            commit: input.revision,
            fingerprint: tree,
          },
          backend: {
            deploymentId: 'zany-rooster-824',
            environment: 'staging',
            origin: convexUrl,
            commit: input.revision,
            fingerprint: tree,
          },
        },
      },
      monitor: { ...binding, status: 'healthy', attempts: ['healthy'] },
      smoke: {
        ...binding,
        status: 'passed',
        failures: [],
        checks: browserNames.flatMap(engine =>
          ['alias', 'immutable'].map(target => ({
            engine,
            target,
            status: 'passed',
          }))
        ),
      },
    },
  };
}

test('combined validation requires independent case inventory and the matching deployed pair', () => {
  const input = completeInput();
  assert.equal(validateStagingReport(input).status, 'clean');
  input.inventory.webkit = ['b'.repeat(64)];
  assert.equal(validateStagingReport(input).status, 'blocked');
  input.inventory.webkit = input.inventory.chromium;
  input.hosted.smoke.webDeploymentId = 'dpl_other';
  assert.equal(validateStagingReport(input).status, 'blocked');
});

test('later retries and incomplete cleanup cannot erase an observed product failure', () => {
  const input = completeInput();
  const first = input.browsers.webkit[0];
  input.browsers.webkit = [
    {
      ...first,
      receipt: {
        ...first.receipt,
        status: 'failed',
        inventory: {
          ...first.receipt.inventory,
          status: 'failed',
          cases: { ['a'.repeat(64)]: ['failed'] },
        },
      },
    },
    { ...first, ordinal: 2, cleanupConfirmed: false },
  ];
  const report = validateStagingReport(input);
  assert.equal(report.status, 'reset');
  assert.equal(report.desktop[2].attempts[0].findings[0].kind, 'product');
});

test('accepts the rollout smoke receipt and preserves independently proven component reuse', () => {
  const input = completeInput();
  const { rollout, smoke } = input.hosted;
  delete input.hosted.smoke;
  rollout.pair.smokeEvidence = smoke;
  rollout.pair.web.commit = revision(6);
  rollout.reuseWeb = true;
  assert.equal(validateStagingReport(input).status, 'clean');
  rollout.reuseBackend = true;
  assert.equal(validateStagingReport(input).kind, 'documentation-reuse');
});

for (const field of ['isolationConfirmed', 'captureConfirmed']) {
  test(`explicitly failed ${field} resets a superseded run while missing evidence cannot pass`, () => {
    const input = completeInput();
    const attempt = input.browsers.webkit[0];
    delete attempt[field];
    assert.equal(validateStagingReport(input).status, 'blocked');
    attempt[field] = false;
    input.superseded = true;
    const failed = validateStagingReport(input);
    assert.equal(failed.status, 'reset');
    assert.equal(failed.desktop[2].attempts[0].status, 'safety-failure');
  });

  test(`a confirmed runner outage cannot mask failed ${field}`, () => {
    const input = completeInput();
    const attempt = input.browsers.webkit[0];
    attempt.jobSucceeded = false;
    attempt.infrastructureConfirmed = true;
    Object.assign(attempt.receipt, {
      status: 'runner-unavailable',
      phase: 'runner-probe',
      isolated: false,
      captureVerified: false,
      fixtureRetired: false,
      inventory: { status: 'incomplete', expectedCases: [], cases: {} },
    });
    delete attempt.isolationConfirmed;
    delete attempt.captureConfirmed;
    assert.equal(validateStagingReport(input).status, 'pause');
    attempt[field] = false;
    assert.equal(validateStagingReport(input).status, 'reset');
  });
}

for (const [field, value] of [
  ['generation', 11],
  ['webDeploymentId', 'dpl_stale'],
  ['backendRevision', revision(9)],
  ['checkedAt', '2026-12-15T15:59:58Z'],
  ['checkedAt', '2026-12-15T16:00:01Z'],
]) {
  test(`embedded smoke requires matching ${field} (${value})`, () => {
    const input = completeInput();
    const { rollout, smoke } = input.hosted;
    delete input.hosted.smoke;
    rollout.pair.smokeEvidence = { ...smoke, [field]: value };
    assert.equal(validateStagingReport(input).status, 'blocked');
    delete rollout.pair.smokeEvidence[field];
    assert.equal(validateStagingReport(input).status, 'blocked');
  });
}
