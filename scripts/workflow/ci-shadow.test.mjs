import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';

const base = 'a'.repeat(40);
const tested = 'b'.repeat(40);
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
function run(command, env = {}) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('./ci-shadow.mjs', import.meta.url)),
      command,
      '--json',
    ],
    {
      env: {
        PATH: process.env.PATH,
        BASE: base,
        GITHUB_SHA: tested,
        GITHUB_EVENT_NAME: 'push',
        ...env,
      },
      encoding: 'utf8',
    }
  );
  assert.ok(stdout, stderr);
  const report = JSON.parse(stdout);
  assert.equal(status, report.exitCode);
  return report;
}
test('push and missing PR metadata always propose full coverage with bounded reasons', () => {
  for (const event of ['push', 'pull_request']) {
    const { plan, exitCode } = run('plan', { GITHUB_EVENT_NAME: event });
    assert.equal(exitCode, 0);
    assert.equal(plan.base, base);
    assert.equal(plan.tested, tested);
    assert.deepEqual(plan.decisions.map(c => c.id).sort(), [...groups].sort());
    assert.ok(plan.decisions.every(c => c.status === 'ready' && c.reason));
  }
});

function summary(change = () => {}) {
  const plan = {
    base,
    tested,
    decisions: groups.map(id =>
      ['test-mobile', 'test-shared'].includes(id)
        ? {
            id,
            status: 'not-applicable',
            reason: 'No affected consumer in ' + id.slice(5),
          }
        : { id, status: 'ready', reason: 'Repository-wide coverage' }
    ),
  };
  const needs = Object.fromEntries(
    [...groups, 'plan'].map(id => [id, { result: 'success' }])
  );
  change(plan, needs);
  needs.plan.outputs = { plan: JSON.stringify(plan) };
  return run('summary', {
    GITHUB_EVENT_NAME: 'pull_request',
    NEEDS: JSON.stringify(needs),
  });
}
test('summary compares all results even when proposed exclusions hide multiple failures', () => {
  assert.equal(summary().exitCode, 0);
  const report = summary((_, needs) => {
    needs['test-mobile'].result = 'failure';
    needs['test-shared'].result = 'failure';
  });
  assert.equal(report.exitCode, 1);
  assert.deepEqual(report.hiddenFailures.sort(), [
    'test-mobile',
    'test-shared',
  ]);
  assert.equal(report.rolloutBlocked, true);
});

test('summary rejects malformed, missing, duplicate and stale selections or incomplete verification', () => {
  for (const change of [
    p => p.decisions.pop(),
    p => (p.decisions[0] = p.decisions[1]),
    p => (p.decisions[0].status = 'maybe'),
    p => (p.decisions[4].reason = ' '),
    p => (p.tested = base),
    p => (p.base = tested),
    (_, n) => delete n['test-sdks'],
    (_, n) => (n.plan.result = 'failure'),
    (_, n) => (n['test-web'].result = 'failure'),
    (_, n) => (n['test-portal'].result = 'cancelled'),
    (_, n) => (n['test-mobile'].result = 'skipped'),
    p => (p.decisions[4].reason = 'No affected consumer in web'),
  ])
    assert.equal(summary(change).rolloutBlocked, true, String(change));
});

test('planner crash still publishes every group and blocks the summary', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-shadow-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'summary.md');
  const report = run('summary', {
    GITHUB_STEP_SUMMARY: path,
    NEEDS: JSON.stringify({
      plan: { result: 'failure', outputs: { plan: '' } },
    }),
  });
  assert.equal(report.exitCode, 1);
  assert.equal(report.rolloutBlocked, true);
  const markdown = readFileSync(path, 'utf8');
  for (const id of groups)
    assert.ok(markdown.includes(id + ' | unknown | unknown'));
  assert.ok(markdown.includes('Rollout blocked'));
});

test('rollback to all groups rejects stalled and stale evidence until the current revision succeeds', () => {
  function full(plan) {
    for (const group of plan.decisions)
      Object.assign(group, {
        status: 'ready',
        reason: 'Repository-wide coverage',
      });
  }
  assert.deepEqual(
    summary((_, needs) => (needs['test-mobile'].result = 'failure'))
      .hiddenFailures,
    ['test-mobile']
  );
  assert.equal(
    summary((plan, needs) => {
      full(plan);
      needs['test-mobile'].result = 'skipped';
    }).exitCode,
    1
  );
  assert.equal(
    summary((plan, needs) => {
      full(plan);
      delete needs['test-mobile'];
    }).exitCode,
    1
  );
  assert.equal(
    summary(plan => {
      full(plan);
      plan.tested = base;
    }).exitCode,
    1
  );
  const current = summary(full);
  assert.equal(current.exitCode, 0);
  assert.equal(current.checks.filter(c => c.proposal === 'run').length, 9);
});
