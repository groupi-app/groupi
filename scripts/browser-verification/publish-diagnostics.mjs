import { appendFileSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { classifyReceipt } from './diagnostics.mjs';

const {
  BROWSER: browser,
  PROOF_REVISION: revision,
  PROOF_RECEIPT: rawPath,
  GITHUB_OUTPUT: output,
  GITHUB_STEP_SUMMARY: summary,
  EXCEPTION_POLICY: policyPath,
  RUN_OUTCOME: outcome,
  RUNNER_PROBE: probe,
} = process.env;
let receipt;
if (probe === 'failure') {
  receipt = {
    browser,
    revision,
    mode: 'suite',
    scenario: 'normal',
    status: 'runner-unavailable',
    phase: 'runner-probe',
    attempt: 'groupi-proof-00000000000000000000',
    inventory: { status: 'incomplete', expectedCases: [], cases: {} },
    releaseEligible: false,
    diagnosticOnly: true,
    injected: false,
    isolated: false,
    captureVerified: false,
    fixtureRetired: false,
    discarded: true,
    elapsedSeconds: 0,
    startupSeconds: 0,
    preparationSeconds: 0,
    diskAvailableKiB: 0,
  };
} else {
  try {
    if (statSync(rawPath).size <= 1024 * 1024)
      receipt = JSON.parse(readFileSync(rawPath, 'utf8'));
  } catch {
    // Missing or malformed evidence cannot establish safety or a clean run.
  }
}

let policy;
try {
  if (policyPath) policy = JSON.parse(readFileSync(policyPath, 'utf8'));
} catch {
  // An unavailable policy grants no exceptions.
}
const result = classifyReceipt(receipt, {
  browser,
  revision,
  policy,
  runnerUnavailable: probe === 'failure',
  exitCode: outcome === 'success',
});
const safe = result.status !== 'unsafe';
const passing = ['passed', 'passed-with-exceptions'].includes(result.status);
appendFileSync(
  output,
  `safe=${safe}\nretention=${passing ? 7 : 14}\nstatus=${result.status}\n`
);
appendFileSync(
  summary,
  `### Browser diagnostics (${browser})\n\n- Result: ${result.status}\n`
);
if (safe) {
  writeFileSync(process.argv[2], JSON.stringify(receipt));
  const flakes = result.findings.filter(
    finding => finding.kind === 'flake'
  ).length;
  const executed = Object.values(result.cases).filter(attempts =>
    attempts.some(outcome => outcome !== 'skipped')
  ).length;
  appendFileSync(
    summary,
    [
      `- Cases observed: ${Object.keys(result.cases).length}/${receipt.inventory.expectedCases.length}`,
      `- Flaky executions: ${flakes}/${executed} (advisory target below 1%)`,
      `- Preparation: ${receipt.preparationSeconds}s. Startup: ${receipt.startupSeconds}s. Elapsed: ${receipt.elapsedSeconds}s.`,
      `- Isolation: ${receipt.isolated}. Delivery capture: ${receipt.captureVerified}. Fixture retired: ${receipt.fixtureRetired}. Stack discarded: ${receipt.discarded}.`,
      ...(receipt.inventory.failures ?? []).map(
        ([id, retry, category, phase, line, route, callSite]) =>
          `- Case \`${id}\` attempt ${retry + 1}: ${category} during ${phase}${route ? ` on ${route}` : ''} (case source line ${line})${callSite ? `, React hydration site ${callSite}` : ''}.`
      ),
      ...result.findings.map(
        finding =>
          `- Case \`${finding.caseId}\`: ${finding.kind}${finding.signature ? ` (${finding.signature})` : ''}${finding.issue ? ` (#${finding.issue})` : ''}`
      ),
      ...(result.status === 'investigate'
        ? [
            '- Investigate the missing or inconclusive run evidence before retrying.',
          ]
        : []),
      '',
    ].join('\n')
  );
}
process.exitCode = passing || result.status === 'infrastructure' ? 0 : 1;
