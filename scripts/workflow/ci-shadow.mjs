import process from 'node:process';
import { appendFileSync } from 'node:fs';
import { eventPR, shaPattern } from './base.mjs';
import { impact } from './impact.mjs';
import { createReport, printReport } from './report.mjs';

const groups = [
  'quality-checks',
  'test-builds',
  'test-web',
  'test-history',
  'test-mobile',
  'test-shared',
  'test-convex',
  'test-portal',
  'test-sdks',
];
const {
  BASE: base,
  GITHUB_SHA: tested,
  GITHUB_EVENT_NAME: event,
  GITHUB_OUTPUT,
  GITHUB_STEP_SUMMARY,
} = process.env;

function valid(plan) {
  return (
    shaPattern.test(base) &&
    shaPattern.test(tested) &&
    plan?.base === base &&
    plan.tested === tested &&
    Array.isArray(plan.decisions) &&
    plan.decisions.length === groups.length &&
    groups.every(id => {
      const item = plan.decisions.find(c => c?.id === id);
      return (
        typeof item?.reason === 'string' &&
        /^[A-Za-z0-9 ,.-]{1,180}$/.test(item.reason) &&
        item.reason.trim() &&
        (item.status === 'ready' ||
          (event === 'pull_request' &&
            item.status === 'not-applicable' &&
            item.reason ===
              'No affected consumer in ' +
                (id === 'test-history'
                  ? 'web'
                  : id === 'test-sdks'
                    ? 'sdk, python-sdk, cli'
                    : id.slice(5)) &&
            !['quality-checks', 'test-builds'].includes(id)))
      );
    })
  );
}

function select() {
  let pr;
  if (event === 'pull_request') {
    try {
      pr = eventPR();
    } catch {
      return full('Unverified event');
    }
    if (pr.base.sha !== base) return full('Unverified base');
  } else return full('Push requires full coverage');
  const report = impact({ pr });
  if (report.unresolved) return full('Uncertain comparison');
  return report.checks;
}
function full(reason) {
  return groups.map(id => ({ id, status: 'ready', reason }));
}
function propose() {
  const plan = { base, tested, decisions: select() };
  if (!valid(plan)) throw Error('Invalid selection');
  if (GITHUB_OUTPUT)
    appendFileSync(GITHUB_OUTPUT, 'plan=' + JSON.stringify(plan) + '\n');
  return createReport({ stage: 'ci-plan', plan, checks: plan.decisions });
}

function summarize() {
  const needs = JSON.parse(process.env.NEEDS);
  let plan;
  try {
    plan = JSON.parse(needs.plan?.outputs?.plan);
  } catch {
    /* A crashed planner can have no output. */
  }
  const verified = needs.plan?.result === 'success' && valid(plan);
  const hiddenFailures = [];
  const checks = [
    {
      id: 'plan',
      status: verified ? 'ready' : 'failed',
      reason: verified
        ? 'Verified selection'
        : 'Missing, failed, invalid or stale selection',
    },
  ];
  const rows = [
    '## CI shadow comparison',
    'Base ' + base + ' · tested ' + tested,
    checks[0].reason,
    '',
    'Group | Proposed | Actual | Reason',
    '---|---|---|---',
  ];
  for (const id of groups) {
    const decision = verified && plan.decisions.find(c => c.id === id);
    const actual = needs[id]?.result;
    const result = ['success', 'failure', 'cancelled', 'skipped'].includes(
      actual
    )
      ? actual
      : 'unknown';
    const excluded = decision?.status === 'not-applicable';
    const proposal = verified ? (excluded ? 'exclude' : 'run') : 'unknown';
    if (excluded && result === 'failure') hiddenFailures.push(id);
    const reason = decision?.reason || 'No verified decision';
    rows.push([id, proposal, result, reason].join(' | '));
    checks.push({
      id,
      status:
        result === 'success'
          ? 'ready'
          : result === 'cancelled'
            ? 'cancelled'
            : 'failed',
      result,
      proposal,
      reason,
    });
  }
  const rolloutBlocked = checks.some(c => c.status !== 'ready');
  rows.push(
    '',
    'Hidden failures — ' + (hiddenFailures.join(', ') || 'none observed'),
    rolloutBlocked ? 'Rollout blocked.' : 'Full verification remains required.'
  );
  if (GITHUB_STEP_SUMMARY)
    appendFileSync(GITHUB_STEP_SUMMARY, rows.join('\n') + '\n');
  return createReport({
    stage: 'ci-summary',
    base,
    tested,
    checks,
    hiddenFailures,
    rolloutBlocked,
  });
}
const [command, ...rest] = process.argv
  .slice(2)
  .filter(arg => arg !== '--json');
if (rest.length || !['plan', 'summary'].includes(command))
  throw Error('Expected plan or summary');
printReport(command === 'plan' ? propose() : summarize());
