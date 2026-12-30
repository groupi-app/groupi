import { createHash } from 'node:crypto';
import { recoverEvidence } from './trusted-evidence-proof.mjs';
import { isDeepStrictEqual } from 'node:util';
import { classifyReceipt } from './browser-verification/diagnostics.mjs';

const threshold = 10;

function authenticatedReports(config) {
  const records = recoverEvidence(config.reports, config.checkpoint);
  if (
    config.repositoryId !== 645521167 ||
    !Number.isSafeInteger(config.workflowId) ||
    config.workflowId < 1 ||
    ![config.policy, config.tests, config.currentRevision].every(sha) ||
    !Number.isFinite(Date.parse(config.operationalSince))
  )
    throw new Error();
  // A valid checkpoint proves only what was written. Reconcile it against
  // the independent observer's complete inventory, including excluded runs.
  const { expectedAttempts, exceptions } = config;
  if (
    !Array.isArray(expectedAttempts) ||
    expectedAttempts.length !== records.length ||
    !exceptions ||
    !['exceptions', 'productCases', 'safetyCases'].every(key =>
      Array.isArray(exceptions[key])
    )
  )
    throw new Error();
  const expected = new Map(
    expectedAttempts.map(entry => [entry.runId + '/' + entry.runAttempt, entry])
  );
  const reports = records.map(({ observation }) => {
    const bytes = config.manifests[observation.manifestDigest];
    if (
      typeof bytes !== 'string' ||
      createHash('sha256').update(bytes).digest('hex') !==
        observation.manifestDigest
    )
      throw new Error('Manifest digest mismatch');
    const input = JSON.parse(bytes);
    const { runId, runAttempt, revision, tree, generation, kind } = input;
    const key = runId + '/' + runAttempt;
    if (
      !isDeepStrictEqual(expected.get(key), {
        runId,
        runAttempt,
        revision,
        tree,
        generation,
        kind,
      }) ||
      !isDeepStrictEqual(input.exceptions, exceptions) ||
      observation.repositoryId !== config.repositoryId ||
      observation.workflowId !== config.workflowId ||
      observation.policy !== config.policy ||
      observation.tests !== config.tests ||
      input.tree !== observation.source ||
      input.runId !== observation.runId ||
      input.runAttempt !== observation.runAttempt ||
      input.observedAt !== observation.observedAt
    )
      throw new Error();
    const report = validateStagingReport(
      input,
      exceptions,
      config.capacityApprovals
    );
    return { ...report, trust: 'protected' };
  });
  return reports;
}

export function evaluateStagingQualification(config) {
  const { currentRevision, operationalSince } = config;
  const reports = config.manifests ? authenticatedReports(config) : [];
  const start = Date.parse(operationalSince);
  const seen = new Set();
  const rejected = new Set();
  const attempts = new Map();
  const generations = new Map();
  let latest;
  let count = 0;

  const ordered = reports
    .filter(
      report =>
        report.trust === 'protected' &&
        report.kind === 'staging' &&
        Date.parse(report.observedAt) >= start
    )
    .sort((a, b) => a.generation - b.generation || a.runAttempt - b.runAttempt);
  for (const report of ordered) {
    const key = report.runId + '/' + report.runAttempt;
    const previous = attempts.get(key);
    if (previous) {
      if (JSON.stringify(previous) !== JSON.stringify(report))
        throw new Error('Conflicting staging attempt');
      continue;
    }
    attempts.set(key, report);

    const previousGeneration = generations.get(report.generation);
    if (
      previousGeneration &&
      (previousGeneration.revision !== report.revision ||
        previousGeneration.runId !== report.runId)
    )
      throw new Error('Conflicting staging generation');
    generations.set(report.generation, report);
    const repeated = seen.has(report.revision);
    seen.add(report.revision);
    if (report.status === 'reset') rejected.add(report.revision);
    if (report.status === 'reset' || report.status === 'blocked') count = 0;
    if (
      report.status === 'clean' &&
      report.runAttempt === 1 &&
      !repeated &&
      !rejected.has(report.revision)
    ) {
      count++;
    }
    latest = {
      ...report,
      releaseEligible:
        report.revision === currentRevision &&
        !repeated &&
        report.checksPassed &&
        !rejected.has(report.revision),
      status: rejected.has(report.revision)
        ? 'reset'
        : repeated && report.status === 'clean'
          ? 'pause'
          : report.status,
    };
  }

  return {
    count,
    threshold,
    thresholdMet: count >= threshold,
    current:
      Boolean(latest) &&
      latest.revision === currentRevision &&
      latest.status === 'clean' &&
      !rejected.has(latest.revision) &&
      latest.runAttempt === 1,
    latest: latest ?? null,
    enforcementActive: false,
  };
}

export const desktopBrowsers = ['chromium', 'firefox', 'webkit'];
export const mobileBrowsers = ['mobile-chrome', 'mobile-safari'];
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const id = value => Number.isSafeInteger(value) && value > 0;
const cleanBrowser = new Set(['passed', 'passed-with-exceptions']);
const timestamp = value =>
  typeof value === 'string' && Number.isFinite(Date.parse(value));
const ciStatuses = ['success', 'failure', 'cancelled', 'pending'];
const kinds = [
  'staging',
  'documentation-reuse',
  'scheduled',
  'candidate',
  'feasibility',
];

function classifyBrowser(browser, entries, input, policy) {
  const runs = Array.isArray(entries) && entries.length <= 20 ? entries : [];
  const attempts = [];
  for (const [index, run] of runs.entries()) {
    if (!run || run.ordinal !== index + 1) break;
    const { receipt } = run;
    const expected = input.inventory?.[browser];
    const observed = receipt?.inventory?.expectedCases;
    const inventoryConfirmed =
      Array.isArray(expected) &&
      expected.length > 0 &&
      Array.isArray(observed) &&
      expected.length === observed.length &&
      new Set(expected).size === expected.length &&
      expected.every(caseId => observed.includes(caseId));
    const classification = classifyReceipt(receipt, {
      browser,
      revision: input.revision,
      exitCode: run.jobSucceeded === true,
      runnerUnavailable:
        run.infrastructureConfirmed === true &&
        run.jobSucceeded === false &&
        run.testsStarted === false &&
        receipt?.suiteExitCode == null,
      now: new Date(input.observedAt),
      policy,
    });
    const safetyBreach =
      run.isolationConfirmed === false || run.captureConfirmed === false;
    let status = safetyBreach ? 'safety-failure' : classification.status;
    if (
      cleanBrowser.has(status) &&
      (!inventoryConfirmed ||
        run.jobSucceeded !== true ||
        (classification.status === 'passed' &&
          (receipt.status !== 'passed' ||
            receipt.inventory.status !== 'passed')) ||
        (desktopBrowsers.includes(browser) && receipt.diagnosticOnly))
    ) {
      status = 'unconfirmed-pass';
    }
    attempts.push({
      status,
      diagnosticReviewed:
        mobileBrowsers.includes(browser) &&
        status === 'failed' &&
        classification.complete === true &&
        inventoryConfirmed &&
        receipt.status === 'failed' &&
        receipt.inventory.status === 'failed' &&
        Object.values(classification.cases).every(
          results =>
            results.length === 1 &&
            ['failed', 'passed', 'timedOut'].includes(results[0])
        ) &&
        run.regressionConfirmed === false,
      regressionConfirmed: run.regressionConfirmed === true,
      findings: classification.findings,
      cases: classification.cases ?? {},
      cleanupConfirmed: run.cleanupConfirmed === true,
      safetyVerified:
        classification.safetyVerified === true &&
        run.isolationConfirmed === true &&
        run.captureConfirmed === true,
      elapsedSeconds:
        classification.status === 'unsafe' ? null : receipt.elapsedSeconds,
    });
  }
  return {
    browser,
    attempts,
    complete: Boolean(runs.length && runs.length === attempts.length),
  };
}

function hostedChecks(input) {
  const { rollout, monitor, smoke } = input.hosted ?? {};
  const { pair } = rollout ?? {};
  const web = pair?.web;
  const backend = pair?.backend;
  const pointInTime =
    timestamp(pair?.checkedAt) &&
    Date.parse(pair.checkedAt) <= Date.parse(input.observedAt);
  const pairVerified =
    rollout?.status === 'verified' &&
    rollout.advisory !== true &&
    pair?.kind === 'automatic' &&
    pair.advisory !== true &&
    rollout.candidateRevision === input.revision &&
    pair?.status === 'verified' &&
    pointInTime &&
    pair.alias === 'https://test.groupi.gg' &&
    typeof web?.deploymentId === 'string' &&
    /^dpl_[a-zA-Z0-9]+$/.test(web.deploymentId) &&
    typeof web.projectId === 'string' &&
    /^prj_[a-zA-Z0-9]+$/.test(web.projectId) &&
    typeof web.deploymentHost === 'string' &&
    /^groupi-[a-z0-9-]+\.vercel\.app$/.test(web.deploymentHost) &&
    web.branch === 'test' &&
    web.environment === 'preview' &&
    web.convexUrl === 'https://zany-rooster-824.convex.cloud' &&
    web.convexSiteUrl === 'https://zany-rooster-824.convex.site' &&
    backend?.deploymentId === 'zany-rooster-824' &&
    backend.environment === 'staging' &&
    backend.origin === web.convexUrl &&
    sha(web.commit) &&
    sha(web.fingerprint) &&
    sha(backend.commit) &&
    sha(backend.fingerprint) &&
    (rollout.reuseWeb === true ||
      (web.commit === input.revision && web.fingerprint === input.tree)) &&
    (rollout.reuseBackend === true ||
      (backend.commit === input.revision &&
        backend.fingerprint === input.tree));
  const binding = evidence =>
    evidence?.generation === input.generation &&
    evidence.advisory !== true &&
    evidence?.webDeploymentId === web?.deploymentId &&
    evidence?.backendRevision === backend?.commit &&
    timestamp(evidence.checkedAt) &&
    Date.parse(evidence.checkedAt) >= Date.parse(pair?.checkedAt) &&
    Date.parse(evidence.checkedAt) <= Date.parse(input.observedAt);
  const configuration =
    pairVerified &&
    binding(monitor) &&
    monitor.status === 'healthy' &&
    Array.isArray(monitor.attempts) &&
    monitor.attempts.length === 1 &&
    monitor.attempts[0] === 'healthy' &&
    Date.parse(monitor.checkedAt) >= pair.followUpAt;
  const smokeResult = smoke ?? pair?.smokeEvidence;
  function matrixPassed(result) {
    const checks = result?.checks;
    return (
      binding(result) &&
      result.status === 'passed' &&
      Array.isArray(result.failures) &&
      result.failures.length === 0 &&
      Array.isArray(checks) &&
      checks.length === 6 &&
      desktopBrowsers.every(engine =>
        ['alias', 'immutable'].every(target =>
          checks.some(
            check =>
              check?.engine === engine &&
              check.target === target &&
              check.status === 'passed'
          )
        )
      )
    );
  }
  const smokePassed =
    pairVerified &&
    (!smoke ||
      !pair.smokeEvidence ||
      isDeepStrictEqual(smoke, pair.smokeEvidence)) &&
    matrixPassed(smokeResult) &&
    id(pair.acceptedAt) &&
    Date.parse(smokeResult.checkedAt) <= pair.acceptedAt;
  const followUpPassed =
    smokePassed &&
    id(pair.followUpAt) &&
    pair.followUpAt - pair.acceptedAt >= 300_000 &&
    matrixPassed(pair.followUpEvidence) &&
    Date.parse(pair.followUpEvidence.checkedAt) >= pair.followUpAt &&
    Date.parse(pair.followUpEvidence.checkedAt) <=
      Date.parse(monitor?.checkedAt);
  return {
    pairVerified: Boolean(pairVerified),
    documentationReuse:
      pairVerified &&
      rollout.reuseWeb === true &&
      rollout.reuseBackend === true,
    configuration: Boolean(configuration),
    smokePassed: Boolean(smokePassed),
    followUpPassed: Boolean(followUpPassed),
    webRevision: sha(web?.commit)
      ? web.commit
      : sha(input.publicIdentity?.webRevision)
        ? input.publicIdentity.webRevision
        : null,
    backendRevision: sha(backend?.commit)
      ? backend.commit
      : sha(input.publicIdentity?.backendRevision)
        ? input.publicIdentity.backendRevision
        : null,
    alias: pairVerified ? pair.alias : null,
    recovery: ['recovered', 'owner-review'].includes(rollout?.status)
      ? rollout.status
      : null,
  };
}

function releaseChecks(input, approvals) {
  const ci = input.ci;
  const cli = Array.isArray(ci?.cli) ? ci.cli : [];
  const checks = [ci, ci?.rehearsal, ...cli];
  const complete =
    cli.length === 6 &&
    ['windows', 'linux', 'macos'].every(os =>
      [22, 24].every(node =>
        cli.some(job => job?.os === os && job.node === node)
      )
    );
  const bound = check =>
    check?.revision === input.revision &&
    check.advisory !== true &&
    id(check.runId) &&
    check.runAttempt === 1 &&
    check.event === 'push' &&
    check.branch === 'test';
  const exceptions = cli.filter(
    job =>
      bound(job) &&
      job.os === 'macos' &&
      job.status === 'cancelled' &&
      job.reason === 'runner-capacity' &&
      job.runnerAllocated === false &&
      job.testsStarted === false &&
      approvals.filter(proof =>
        isDeepStrictEqual(proof, {
          revision: input.revision,
          tree: input.tree,
          generation: input.generation,
          runId: job.runId,
          runAttempt: job.runAttempt,
          os: job.os,
          node: job.node,
          owner: 'TheiaSurette',
          ownerApproved: true,
          equivalentLocalResult: 'success',
        })
      ).length === 1
  );
  return {
    capacityExceptions: exceptions.map(({ node, runId }) => ({
      node,
      runId,
      status: 'cancelled',
    })),
    status:
      bound(ci) && ciStatuses.includes(ci.status) ? ci.status : 'unverified',
    runId: bound(ci) ? ci.runId : null,
    failed: checks.some(check => check?.status === 'failure'),
    passed:
      complete &&
      checks.every(
        check =>
          bound(check) &&
          (check.status === 'success' || exceptions.includes(check))
      ),
  };
}

export function validateStagingReport(input, policy, approvals = []) {
  const { revision, tree, generation, runId, runAttempt, kind, observedAt } =
    input;
  if (
    !sha(revision) ||
    !sha(tree) ||
    !id(generation) ||
    !id(runId) ||
    !id(runAttempt) ||
    !kinds.includes(kind) ||
    !timestamp(observedAt)
  )
    throw new Error('Invalid staging report identity');
  const ci = releaseChecks(input, approvals);
  const browser = name =>
    classifyBrowser(name, input.browsers?.[name], input, policy);
  const desktop = desktopBrowsers.map(browser);
  const mobile = mobileBrowsers.map(browser);
  const browsers = [...desktop, ...mobile];
  const required = browsers.flatMap(result => result.attempts);
  const hosted = hostedChecks(input);
  const adverse =
    input.visualRegressionConfirmed === true ||
    browsers.some(({ browser, attempts }) =>
      attempts.some(
        attempt =>
          attempt.regressionConfirmed ||
          ['unexpected-skip', 'flaky', 'safety-failure', 'unsafe'].includes(
            attempt.status
          ) ||
          attempt.findings.some(
            finding =>
              ['flake', 'skip'].includes(finding.kind) ||
              (desktopBrowsers.includes(browser) && finding.kind === 'product')
          )
      )
    );
  const cleaned = browsers.every(
    result =>
      result.complete &&
      result.attempts.every(attempt => attempt.cleanupConfirmed)
  );
  const visualReviewed =
    input.visual === 'passed' ||
    (input.visual === 'failed' && input.visualRegressionConfirmed === false);
  const passed = attempt =>
    (cleanBrowser.has(attempt.status) || attempt.diagnosticReviewed) &&
    attempt.safetyVerified;
  const clean =
    cleaned &&
    visualReviewed &&
    browsers.every(
      ({ attempts }) => attempts.length === 1 && passed(attempts[0])
    );
  const checksPassed =
    clean &&
    !adverse &&
    input.superseded !== true &&
    input.advisory !== true &&
    input.hosted?.rollout?.advisory !== true &&
    (!input.hosted?.rollout?.pair ||
      input.hosted.rollout.pair.kind === 'automatic') &&
    runAttempt === 1 &&
    ci.passed;
  let status = 'blocked';
  if (adverse || !cleaned || ci.failed) status = 'reset';
  else if (
    input.superseded === true ||
    (required.length <= browsers.length + 1 &&
      browsers.every(
        ({ attempts }) =>
          attempts.length === 1 || attempts[0].status === 'infrastructure'
      ) &&
      required.some(attempt => attempt.status === 'infrastructure') &&
      required.every(
        attempt => passed(attempt) || attempt.status === 'infrastructure'
      ))
  )
    status = 'pause';
  else if (
    checksPassed &&
    hosted.pairVerified &&
    hosted.configuration &&
    hosted.followUpPassed
  )
    status =
      ci.capacityExceptions.length ||
      required.some(attempt => attempt.status === 'passed-with-exceptions')
        ? 'pause'
        : 'clean';

  const started = Date.parse(input.startedAt);
  const elapsedSeconds =
    started <= Date.parse(observedAt)
      ? Math.ceil((Date.parse(observedAt) - started) / 1000)
      : null;
  return {
    revision,
    tree,
    generation,
    runId,
    runAttempt,
    kind:
      kind === 'staging' && hosted.documentationReuse && status !== 'reset'
        ? 'documentation-reuse'
        : kind,
    observedAt,
    status,
    trust: 'observational',
    releaseEligible: false,
    checksPassed,
    ci,
    desktop,
    mobile,
    hosted,
    elapsedSeconds,
    advisoryTargetSeconds: 1500,
    visual: ['passed', 'failed', 'pending'].includes(input.visual)
      ? input.visual
      : 'unverified',
  };
}
