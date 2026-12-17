import { classifyReceipt } from './browser-verification/diagnostics.mjs';

const threshold = 10;

export function evaluateStagingQualification({
  reports,
  currentRevision,
  operationalSince,
}) {
  const start = Date.parse(operationalSince);
  const counted = new Set();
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
    if (report.status === 'reset') rejected.add(report.revision);
    if (report.status === 'reset' || report.status === 'blocked') count = 0;
    if (
      report.status === 'clean' &&
      report.runAttempt === 1 &&
      !counted.has(report.revision) &&
      !rejected.has(report.revision)
    ) {
      counted.add(report.revision);
      count++;
    }
    latest = {
      ...report,
      status: rejected.has(report.revision) ? 'reset' : report.status,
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
      runnerUnavailable: run.infrastructureConfirmed === true,
      now: new Date(input.observedAt),
      policy,
    });
    const safetyBreach =
      run.isolationConfirmed === false || run.captureConfirmed === false;
    let status = safetyBreach ? 'safety-failure' : classification.status;
    if (
      cleanBrowser.has(status) &&
      (!inventoryConfirmed ||
        !run.jobSucceeded ||
        (classification.status === 'passed' &&
          (receipt.status !== 'passed' ||
            receipt.inventory.status !== 'passed')) ||
        (desktopBrowsers.includes(browser) && receipt.diagnosticOnly))
    ) {
      status = 'unconfirmed-pass';
    }
    attempts.push({
      status,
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
    monitor.attempts.at(-1) === 'healthy';
  const smokeResult = smoke ?? pair?.smokeEvidence;
  const checks = Array.isArray(smokeResult?.checks) ? smokeResult.checks : [];
  const smokePassed =
    pairVerified &&
    (smoke ? binding(smoke) : true) &&
    smokeResult?.status === 'passed' &&
    Array.isArray(smokeResult.failures) &&
    smokeResult.failures.length === 0 &&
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
    );
  return {
    pairVerified: Boolean(pairVerified),
    documentationReuse:
      pairVerified &&
      rollout.reuseWeb === true &&
      rollout.reuseBackend === true,
    configuration: Boolean(configuration),
    smokePassed: Boolean(smokePassed),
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

export function validateStagingReport(input, policy) {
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
  const ci =
    input.ci?.revision === revision &&
    id(input.ci.runId) &&
    ciStatuses.includes(input.ci.status)
      ? { status: input.ci.status, runId: input.ci.runId }
      : { status: 'unverified' };
  const browser = name =>
    classifyBrowser(name, input.browsers?.[name], input, policy);
  const desktop = desktopBrowsers.map(browser);
  const mobile = mobileBrowsers.map(browser);
  const required = desktop.flatMap(result => result.attempts);
  const hosted = hostedChecks(input);
  const adverse = required.some(
    attempt =>
      [
        'failed',
        'unexpected-skip',
        'flaky',
        'safety-failure',
        'unsafe',
      ].includes(attempt.status) ||
      attempt.findings.some(finding =>
        ['product', 'flake', 'skip'].includes(finding.kind)
      )
  );
  const cleaned = desktop.every(
    result =>
      result.complete &&
      result.attempts.every(attempt => attempt.cleanupConfirmed)
  );
  const clean =
    cleaned &&
    desktop.every(
      ({ attempts }) =>
        attempts.length === 1 &&
        cleanBrowser.has(attempts[0].status) &&
        attempts[0].safetyVerified
    );
  let status = 'blocked';
  if (adverse || !cleaned || ci.status === 'failure') status = 'reset';
  else if (
    input.superseded === true ||
    (required.some(attempt => attempt.status === 'infrastructure') &&
      required.every(attempt =>
        ['passed', 'passed-with-exceptions', 'infrastructure'].includes(
          attempt.status
        )
      ))
  )
    status = 'pause';
  else if (
    clean &&
    runAttempt === 1 &&
    ci.status === 'success' &&
    hosted.pairVerified &&
    hosted.configuration &&
    hosted.smokePassed
  )
    status = 'clean';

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
