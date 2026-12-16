import { uniqueFailureDiagnostics } from '../local-browser-proof/failure-diagnostic.mjs';
const hash = /^[a-f0-9]{64}$/;
const statuses = [
  'passed',
  'failed',
  'flaky',
  'incomplete',
  'cancelled',
  'preparation-failure',
  'application-failure',
  'runner-unavailable',
  'isolation-failure',
  'backend-failure',
  'capture-failure',
];
const phases = [
  'archive',
  'build',
  'images',
  'namespace',
  'egress',
  'backend-start',
  'backend-readiness',
  'admin-key',
  'backend-bundle',
  'backend-bundle-permission',
  'backend-bundle-module-resolution',
  'backend-bundle-network',
  'backend-environment',
  'backend-push',
  'http-readiness',
  'capture-readiness',
  'web-start',
  'web-readiness',
  'browser',
  'delivery-proof',
  'complete',
  'runner-probe',
];
const outcomes = ['passed', 'failed', 'timedOut', 'skipped', 'interrupted'];
const browsers = [
  'chromium',
  'firefox',
  'webkit',
  'mobile-chrome',
  'mobile-safari',
];
const booleanFields = [
  'diagnosticOnly',
  'injected',
  'isolated',
  'captureVerified',
  'fixtureRetired',
  'discarded',
];
const timingFields = [
  'elapsedSeconds',
  'startupSeconds',
  'preparationSeconds',
  'diskAvailableKiB',
];

function exactFields(record, fields) {
  return (
    record &&
    typeof record === 'object' &&
    !Array.isArray(record) &&
    Object.keys(record).length === fields.length &&
    fields.every(field => Object.hasOwn(record, field))
  );
}

const exitStatus = value =>
  Number.isInteger(value) && value >= 0 && value <= 255;
const nullableExitStatus = value => value === null || exitStatus(value);

function approvedSkip(caseId, browser, policy, now) {
  if (
    !Array.isArray(policy?.productCases) ||
    !Array.isArray(policy.safetyCases) ||
    !Array.isArray(policy.exceptions) ||
    !policy.productCases.includes(caseId) ||
    policy.safetyCases.includes(caseId)
  )
    return;
  const approvals = policy.exceptions?.filter(
    record => record?.caseId === caseId && record.browser === browser
  );
  if (approvals?.length !== 1) return;
  const approval = approvals[0];
  const approved = Date.parse(approval.approvedAt);
  const expiry = Date.parse(approval.expiresAt);
  if (
    approval.owner === 'TheiaSurette' &&
    approval.category === 'product' &&
    Number.isSafeInteger(approval.issue) &&
    approval.issue > 0 &&
    typeof approval.reason === 'string' &&
    approval.reason.trim() &&
    typeof approval.alternativeCoverage === 'string' &&
    approval.alternativeCoverage.trim() &&
    approved <= now &&
    now < expiry &&
    expiry - approved <= 14 * 86400_000
  )
    return approval.issue;
}

export function classifyReceipt(
  receipt,
  {
    revision,
    browser,
    exitCode,
    runnerUnavailable = false,
    policy,
    now = new Date(),
  }
) {
  const unsafe = { status: 'unsafe', findings: [] };
  const hasProcessStatus = Object.hasOwn(receipt ?? {}, 'exitCode');
  const hasSuiteStatus = Object.hasOwn(receipt ?? {}, 'suiteExitCode');
  if (
    !exactFields(receipt, [
      'revision',
      'browser',
      'scenario',
      'status',
      'phase',
      'mode',
      'attempt',
      'inventory',
      'releaseEligible',
      ...booleanFields,
      ...timingFields,
      ...(hasProcessStatus ? ['exitCode', 'backendExitCode'] : []),
      ...(hasSuiteStatus ? ['suiteExitCode'] : []),
    ]) ||
    (hasProcessStatus &&
      (!exitStatus(receipt.exitCode) ||
        !nullableExitStatus(receipt.backendExitCode))) ||
    (hasSuiteStatus &&
      (!hasProcessStatus || !nullableExitStatus(receipt.suiteExitCode))) ||
    receipt.revision !== revision ||
    !/^[a-f0-9]{40}$/.test(revision) ||
    receipt.browser !== browser ||
    !browsers.includes(browser) ||
    receipt.mode !== 'suite' ||
    receipt.scenario !== 'normal' ||
    receipt.releaseEligible !== false ||
    typeof receipt.attempt !== 'string' ||
    !/^groupi-proof-[a-f0-9]{20}$/.test(receipt.attempt) ||
    !statuses.includes(receipt.status) ||
    !phases.includes(receipt.phase) ||
    booleanFields.some(field => typeof receipt[field] !== 'boolean') ||
    timingFields.some(
      field => !Number.isSafeInteger(receipt[field]) || receipt[field] < 0
    )
  )
    return unsafe;

  const { inventory } = receipt;
  if (
    !exactFields(inventory, [
      'status',
      'expectedCases',
      'cases',
      ...(Object.hasOwn(inventory ?? {}, 'failures') ? ['failures'] : []),
    ]) ||
    !['passed', 'flaky', 'failed', 'incomplete'].includes(inventory.status) ||
    !Array.isArray(inventory.expectedCases) ||
    inventory.expectedCases.some(
      id => typeof id !== 'string' || !hash.test(id)
    ) ||
    !inventory.cases ||
    typeof inventory.cases !== 'object' ||
    Array.isArray(inventory.cases)
  )
    return unsafe;

  const ids = new Set(inventory.expectedCases);
  const entries = Object.entries(inventory.cases);
  if (
    (Object.hasOwn(inventory, 'failures') &&
      (!Array.isArray(inventory.failures) ||
        uniqueFailureDiagnostics(inventory.failures, inventory.cases).length !==
          inventory.failures.length)) ||
    ids.size !== inventory.expectedCases.length ||
    entries.some(
      ([id, attempts]) =>
        !ids.has(id) ||
        !Array.isArray(attempts) ||
        attempts.length < 1 ||
        attempts.length > 3 ||
        attempts.some(outcome => !outcomes.includes(outcome))
    )
  )
    return unsafe;

  const findings = [];
  for (const [caseId, attempts] of entries) {
    const failure = attempts.find(
      outcome => outcome === 'failed' || outcome === 'timedOut'
    );
    if (failure)
      findings.push({
        caseId,
        kind: attempts.at(-1) === 'passed' ? 'flake' : 'product',
        signature: failure,
      });
    if (attempts.includes('skipped')) {
      const issue = approvedSkip(caseId, browser, policy, now);
      findings.push(
        issue ? { caseId, kind: 'exception', issue } : { caseId, kind: 'skip' }
      );
    }
  }
  const safetyVerified =
    receipt.isolated &&
    receipt.captureVerified &&
    receipt.fixtureRetired &&
    receipt.discarded &&
    !receipt.injected;
  const complete =
    inventory.status !== 'incomplete' &&
    ids.size > 0 &&
    entries.length === ids.size;
  const clean =
    complete &&
    entries.every(
      ([, attempts]) => attempts.length === 1 && attempts[0] === 'passed'
    );
  let status = 'investigate';
  if (
    runnerUnavailable &&
    receipt.phase === 'runner-probe' &&
    receipt.status === 'runner-unavailable' &&
    ids.size === 0 &&
    receipt.discarded &&
    !receipt.isolated &&
    !receipt.injected
  )
    status = 'infrastructure';
  else if (
    !safetyVerified &&
    (receipt.isolated ||
      complete ||
      ['isolation-failure', 'capture-failure'].includes(receipt.status))
  )
    status = 'safety-failure';
  else if (findings.some(finding => finding.kind === 'product'))
    status = 'failed';
  else if (findings.some(finding => finding.kind === 'skip'))
    status = 'unexpected-skip';
  else if (findings.some(finding => finding.kind === 'flake')) status = 'flaky';
  else if (
    complete &&
    safetyVerified &&
    receipt.suiteExitCode === 0 &&
    receipt.status === 'failed' &&
    findings.some(finding => finding.kind === 'exception') &&
    entries.every(
      ([, attempts]) =>
        attempts.length === 1 && ['passed', 'skipped'].includes(attempts[0])
    )
  )
    status = 'passed-with-exceptions';
  else if (
    clean &&
    receipt.status === 'passed' &&
    exitCode !== false &&
    (!hasProcessStatus || receipt.exitCode === 0) &&
    (!hasSuiteStatus || receipt.suiteExitCode === 0) &&
    safetyVerified
  )
    status = 'passed';
  return { status, findings, complete, safetyVerified, cases: inventory.cases };
}
