import assert from 'node:assert/strict';
import test from 'node:test';
import { renderStagingReport } from './report-staging-qualification.mjs';
import {
  evaluateStagingQualification,
  validateStagingReport,
} from './staging-qualification.mjs';

import {
  outcome,
  completeInput,
  revision,
  history,
} from './staging-qualification-fixture.mjs';
const current = 10;
const evaluate = (reports, extras = {}) =>
  evaluateStagingQualification(
    history(
      reports.map(report => {
        const input = completeInput(report);
        if (report.status === 'reset') input.ci.status = 'failure';
        if (report.status === 'pause') input.superseded = true;
        if (report.status === 'blocked') delete input.ci.cli;
        return input;
      }),
      extras
    )
  );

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
  assert.equal(evaluateStagingQualification({ reports: [report] }).count, 0);
  const summary = renderStagingReport(report, { count: 0 }, revision(10));
  assert.match(summary, /qualification assessment is unverified/);
  assert.doesNotMatch(summary, /Combined assessment: reset/);
});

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
    attempt.jobSteps = [
      {
        name: 'Check hosted Docker runner before executing candidate code',
        conclusion: 'failure',
      },
    ];
    attempt.receipt.diagnosticOnly = true;
    attempt.testsStarted = false;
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

test('release needs every push check for this revision', () => {
  const input = completeInput();
  delete input.ci.cli;
  assert.equal(validateStagingReport(input).status, 'blocked');
});

test('only a pinned owner exception for this cancelled macOS job can pause', () => {
  const input = completeInput();
  const job = input.ci.cli[5];
  Object.assign(job, {
    status: 'cancelled',
    reason: 'runner-capacity',
    runnerAllocated: false,
    testsStarted: false,
  });
  const proof = {
    revision: input.revision,
    tree: input.tree,
    generation: 10,
    runId: 22,
    runAttempt: 1,
    os: 'macos',
    node: 24,
    owner: 'TheiaSurette',
    ownerApproved: true,
    equivalentLocalResult: 'success',
  };
  input.capacityApprovals = [proof];
  assert.equal(validateStagingReport(input).status, 'blocked');
  const evaluate = () => validateStagingReport(input, undefined, [proof]);
  assert.equal(evaluate().status, 'pause');
  assert.equal(evaluate().ci.passed, true);
  for (const key of Object.keys(proof)) {
    assert.equal(
      validateStagingReport(input, undefined, [{ ...proof, [key]: null }])
        .status,
      'blocked'
    );
  }
  job.testsStarted = true;
  assert.equal(evaluate().status, 'blocked');
  job.status = 'failure';
  assert.equal(evaluate().status, 'reset');
});

test('mobile and visual diagnostics require complete outcomes and investigation', () => {
  const input = completeInput();
  const status = () => validateStagingReport(input).status;
  const [run] = input.browsers['mobile-safari'];
  input.browsers['mobile-safari'] = [];
  assert.notEqual(status(), 'clean');
  input.browsers['mobile-safari'] = [run];
  run.receipt.inventory.status = 'failed';
  run.receipt.status = 'failed';
  run.receipt.inventory.cases['a'.repeat(64)] = ['failed'];
  run.jobSucceeded = false;
  assert.equal(status(), 'blocked');
  run.regressionConfirmed = false;
  assert.equal(status(), 'clean');
  input.visual = 'failed';
  assert.equal(status(), 'blocked');
  input.visualRegressionConfirmed = false;
  assert.equal(status(), 'clean');
  input.visualRegressionConfirmed = true;
  assert.equal(status(), 'reset');
  input.visual = 'passed';
  delete input.visualRegressionConfirmed;
  run.regressionConfirmed = true;
  assert.equal(status(), 'reset');
});

test('only one retry after a confirmed pre-test outage is diagnostic', () => {
  const input = completeInput();
  const runs = input.browsers.webkit;
  const first = runs[0];
  runs.push({
    ...first,
    ordinal: 2,
    receipt: { ...first.receipt, diagnosticOnly: true },
  });
  first.jobSteps = [
    {
      name: 'Check hosted Docker runner before executing candidate code',
      conclusion: 'failure',
    },
  ];
  first.receipt.diagnosticOnly = true;
  first.jobSucceeded = false;
  first.infrastructureConfirmed = true;
  first.testsStarted = false;
  first.receipt = {
    ...first.receipt,
    status: 'runner-unavailable',
    phase: 'runner-probe',
    isolated: false,
    captureVerified: false,
    fixtureRetired: false,
    inventory: { status: 'incomplete', expectedCases: [], cases: {} },
  };
  assert.equal(validateStagingReport(input).status, 'pause');
  runs.push({ ...runs[1], ordinal: 3 });
  assert.equal(validateStagingReport(input).status, 'blocked');
});

test('approved browser skips stay visible without first-pass credit', () => {
  const input = completeInput();
  const receipt = input.browsers.chromium[0].receipt;
  const caseId = 'a'.repeat(64);
  Object.assign(receipt, {
    status: 'failed',
    exitCode: 0,
    backendExitCode: null,
    suiteExitCode: 0,
  });
  receipt.inventory.status = 'failed';
  receipt.inventory.cases[caseId] = ['skipped'];
  const policy = {
    productCases: [caseId],
    safetyCases: [],
    exceptions: [
      {
        caseId,
        browser: 'chromium',
        owner: 'TheiaSurette',
        category: 'product',
        issue: 512,
        reason: 'fixture',
        alternativeCoverage: 'manual',
        approvedAt: '2026-12-14',
        expiresAt: '2026-12-16',
      },
    ],
  };
  const report = validateStagingReport(input, policy);
  assert.equal(report.desktop[0].attempts[0].status, 'passed-with-exceptions');
  assert.equal(report.status, 'pause');
  delete input.hosted;
  const config = { exceptions: policy };
  const result = evaluateStagingQualification({
    ...history([completeInput()], config),
    preflight: history([input], config),
  });
  assert.equal(result.latest.status, 'pause');
  assert.equal(result.count, 0);
});

test('both smoke matrices and monitor must cover the five minute window for the same rollout', () => {
  const input = completeInput();
  const { pair } = input.hosted.rollout;
  const status = () => validateStagingReport(input).status;
  delete pair.followUpEvidence;
  assert.equal(status(), 'blocked');
  pair.acceptedAt = Date.parse('2026-12-15T15:54:59Z');
  pair.followUpAt = pair.acceptedAt + 300000;
  pair.followUpEvidence = {
    ...input.hosted.smoke,
    checkedAt: '2026-12-15T15:59:59Z',
  };
  assert.equal(status(), 'clean');
  pair.followUpAt--;
  assert.equal(status(), 'blocked');
  pair.followUpAt++;
  pair.followUpEvidence.generation++;
  assert.equal(status(), 'blocked');
  pair.followUpEvidence.generation--;
  pair.followUpEvidence.checks = [];
  assert.equal(status(), 'blocked');
});

test('no caller-supplied report can self-authenticate a streak', () => {
  assert.equal(
    evaluateStagingQualification({
      reports: [outcome(10)],
      currentRevision: revision(10),
      operationalSince: '2026-12-15T15:00:00Z',
    }).count,
    0
  );
});

test('a new run ID cannot turn an excluded attempt into a first pass', () => {
  const first = completeInput(outcome(1));
  first.superseded = true;
  const retry = completeInput(
    outcome(2, 'clean', { revision: first.revision })
  );
  const result = evaluateStagingQualification(
    history([first, retry], { currentRevision: first.revision })
  );
  assert.equal(result.count, 0);
  assert.equal(result.current, false);
});

test('only an independently observed protected push is eligible, including owner-approved pushes', () => {
  const input = completeInput();
  input.ownerApproved = true;
  const evaluate = () => evaluateStagingQualification(history([input]));
  assert.equal(evaluate().latest.releaseEligible, true);
  assert.equal(evaluate().count, 1);
  assert.equal(validateStagingReport(input).releaseEligible, false);
  input.hosted.rollout.advisory = true;
  assert.equal(evaluate().count, 0);
  delete input.hosted.rollout.advisory;
  input.hosted.rollout.pair.kind = 'manual';
  assert.equal(evaluate().count, 0);
  input.kind = 'candidate';
  assert.equal(evaluate().latest, null);
});

test('cancellations need a single approval by the repository owner for the hosted job', () => {
  const input = completeInput();
  const job = input.ci.cli[4];
  Object.assign(job, {
    status: 'cancelled',
    reason: 'runner-capacity',
    runnerAllocated: false,
    testsStarted: false,
  });
  const proof = {
    revision: input.revision,
    tree: input.tree,
    generation: 10,
    runId: 22,
    runAttempt: 1,
    os: 'macos',
    node: 22,
    ownerApproved: true,
    equivalentLocalResult: 'success',
    owner: 'TheiaSurette',
  };
  const assess = capacityApprovals =>
    evaluateStagingQualification(history([input], { capacityApprovals }));
  assert.equal(assess([proof]).latest.releaseEligible, true);
  assert.equal(assess([proof]).count, 0);
  assert.equal(assess([proof, proof]).latest.releaseEligible, false);
  assert.equal(
    assess([{ ...proof, owner: 'other' }]).latest.releaseEligible,
    false
  );
  job.os = 'linux';
  assert.equal(
    assess([{ ...proof, os: 'linux' }]).latest.releaseEligible,
    false
  );
});

test('every release check is bound to the first protected push attempt', () => {
  for (const target of [
    ci => ci,
    ci => ci.rehearsal,
    ...Array.from({ length: 6 }, (_, i) => ci => ci.cli[i]),
  ]) {
    for (const patch of [
      { status: 'failure' },
      { status: 'cancelled' },
      { runAttempt: 2 },
      { revision: revision(8) },
      { branch: 'main' },
      { event: 'pull_request' },
      { advisory: true },
    ]) {
      const input = completeInput();
      Object.assign(target(input.ci), patch);
      assert.equal(
        validateStagingReport(input).status,
        patch.status === 'failure' ? 'reset' : 'blocked'
      );
    }
  }
  const input = completeInput();
  input.ci.cli[0] = input.ci.cli[1];
  assert.equal(validateStagingReport(input).status, 'blocked');
});

test('a superseded or stale protected release cannot authorize the current head', () => {
  const input = completeInput();
  const result = evaluateStagingQualification(
    history([input], { currentRevision: revision(11) })
  );
  assert.equal(result.count, 1);
  assert.equal(result.latest.releaseEligible, false);
  input.hosted.monitor.attempts = ['public-unavailable', 'healthy'];
  assert.equal(evaluateStagingQualification(history([input])).count, 0);
});

test('advisory run metadata cannot hide a started test as a runner outage', () => {
  const input = completeInput();
  const run = input.browsers.chromium[0];
  run.infrastructureConfirmed = true;
  run.testsStarted = false;
  Object.assign(run.receipt, {
    status: 'runner-unavailable',
    phase: 'runner-probe',
    isolated: false,
    inventory: { status: 'incomplete', expectedCases: [], cases: {} },
    exitCode: 1,
    suiteExitCode: 1,
    backendExitCode: null,
  });
  run.jobSucceeded = false;
  assert.equal(validateStagingReport(input).status, 'blocked');
});

test('advisory hosted observations do not count even inside a checkpoint', () => {
  for (const select of [
    h => h.monitor,
    h => h.smoke,
    h => h.rollout.pair.followUpEvidence,
    h => h.rollout.pair,
  ]) {
    const input = completeInput();
    select(input.hosted).advisory = true;
    assert.equal(evaluateStagingQualification(history([input])).count, 0);
  }
  const config = history([completeInput()]);
  config.manifests[config.reports[0].observation.manifestDigest] += ' ';
  assert.throws(() => evaluateStagingQualification(config), /digest mismatch/);
});

test('manual and candidate rollouts cannot borrow push eligibility', () => {
  for (const kind of ['manual', 'candidate', 'corrective']) {
    const input = completeInput();
    input.hosted.rollout.pair.kind = kind;
    const result = evaluateStagingQualification(history([input]));
    assert.equal(result.latest.releaseEligible, false);
    assert.equal(result.count, 0);
  }
});

test('a mutable branch alias cannot prove an immutable rollout', () => {
  const input = completeInput();
  input.hosted.rollout.pair.web.deploymentHost =
    'groupi-git-test-team.vercel.app';
  const result = evaluateStagingQualification(history([input]));
  assert.equal(result.latest.hosted.pairVerified, false);
  assert.equal(result.count, 0);
});

test('protected preflight preserves nine passes and the same attempt can finalize once', () => {
  const previous = Array.from({ length: 9 }, (_, index) =>
    completeInput(outcome(index + 1))
  );
  const candidate = completeInput();
  const pre = structuredClone(candidate);
  delete pre.hosted;
  const evaluate = finals =>
    evaluateStagingQualification({
      ...history(finals),
      preflight: history([pre]),
    });
  const pending = evaluate(previous);
  assert.equal(pending.count, 9);
  assert.equal(pending.latest.status, 'pending');
  assert.equal(pending.latest.releaseEligible, true);
  assert.equal(pending.current, false);
  const final = evaluate([...previous, candidate]);
  assert.equal(final.count, 10);
  assert.equal(final.current, true);
  pre.ci.status = 'failure';
  for (const finals of [previous, [...previous, candidate]]) {
    const result = evaluate(finals);
    assert.equal(result.count, 0);
    assert.equal(result.latest.status, 'reset');
    assert.equal(result.latest.releaseEligible, false);
  }
});

test('a handled Docker outage and one successful diagnostic retry only pause qualification', () => {
  const input = completeInput();
  const runs = input.browsers.chromium;
  const first = runs[0];
  const retry = structuredClone(first);
  retry.ordinal = 2;
  retry.receipt.diagnosticOnly = true;
  runs.push(retry);
  first.infrastructureConfirmed = true;
  first.testsStarted = false;
  first.jobSteps = [
    { name: 'Record hosted Docker runner unavailable', conclusion: 'success' },
  ];
  Object.assign(first.receipt, {
    attempt: 'groupi-proof-' + '0'.repeat(20),
    status: 'runner-unavailable',
    phase: 'runner-probe',
    diagnosticOnly: true,
    isolated: false,
    captureVerified: false,
    fixtureRetired: false,
    elapsedSeconds: 0,
    startupSeconds: 0,
    preparationSeconds: 0,
    diskAvailableKiB: 0,
    inventory: { status: 'incomplete', expectedCases: [], cases: {} },
  });
  const evaluate = () =>
    evaluateStagingQualification(history([completeInput(outcome(9)), input]));
  const result = evaluate();
  assert.equal(result.latest.status, 'pause');
  assert.equal(result.latest.releaseEligible, false);
  assert.equal(result.count, 1);
  first.jobSteps[0].conclusion = 'skipped';
  assert.equal(evaluate().latest.status, 'blocked');
  first.jobSteps[0].conclusion = 'success';
  first.jobSteps.push({
    name: 'Run selected project in a disposable local stack',
    conclusion: 'failure',
  });
  assert.equal(evaluate().latest.status, 'blocked');
  first.jobSteps.pop();
  first.testsStarted = true;
  assert.equal(evaluate().latest.status, 'blocked');
  first.testsStarted = false;
  retry.receipt.status = 'failed';
  retry.receipt.inventory.status = 'failed';
  retry.receipt.inventory.cases = { ['a'.repeat(64)]: ['failed'] };
  assert.equal(evaluate().latest.status, 'reset');
});

test('preflight identity must match and supersession cannot hide a blocked final', () => {
  const final = completeInput();
  const pre = structuredClone(final);
  delete pre.hosted;
  const evaluate = () =>
    evaluateStagingQualification({
      ...history([final]),
      preflight: history([pre]),
    });
  pre.tree = revision(30);
  assert.throws(evaluate, /Conflicting staging preflight/);
  pre.tree = final.tree;
  pre.superseded = true;
  final.hosted.rollout.pair.web.deploymentHost =
    'groupi-git-test-team.vercel.app';
  assert.equal(evaluate().latest.status, 'blocked');
});
