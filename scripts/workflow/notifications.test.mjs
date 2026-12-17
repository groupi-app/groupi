import { setTimeout, clearTimeout } from 'node:timers';
import process from 'node:process';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const head = 'a'.repeat(40);
function event(id, status = 'failed', extra = {}) {
  return {
    id,
    kind: 'check',
    head,
    check: 'tests',
    cause: 'infra',
    status,
    ...extra,
  };
}
function report(events, overrides = {}) {
  return {
    schemaVersion: 1,
    stage: 'watch',
    watch: {
      repository: 'groupi-app/groupi',
      pr: 22,
      head,
      state: 'open',
      events,
      ...overrides,
    },
  };
}
function preview(input, code = 0) {
  const r = spawnSync(
    process.execPath,
    [import.meta.dirname + '/notifications.mjs', '--json'],
    { input: JSON.stringify(input), encoding: 'utf8' }
  );
  assert.equal(r.status, code, r.stderr + r.stdout);
  assert.doesNotMatch(r.stdout, /ghp_fixture/);
  return JSON.parse(r.stdout);
}

test('retries preserve the reported incident until one recovery', () => {
  const result = preview(
    report([
      event('a', 'failed', { outcome: 'delivered' }),
      event('b'),
      event('c', 'passed'),
      event('d', 'passed'),
    ])
  );
  assert.deepEqual(
    result.decisions.map(d => d.change),
    ['new', 'duplicate', 'recovery', 'duplicate']
  );
  assert.equal(result.decisions[1].route, 'silent');
});
test('material escalations, routine work and distinct incident identities', () => {
  const { decisions } = preview({
    reports: [
      report([
        event('a'),
        event('b', 'failed', { signal: 'production-failure' }),
        event('c', 'failed', { cause: 'budget' }),
        event('d', 'passed', { check: 'types' }),
        event('e', 'passed', { check: 'merge', signal: 'ready' }),
        event('f', 'received', { kind: 'comment', check: 'routine' }),
      ]),
      report([event('a')], { pr: 23 }),
      report([event('a', 'failed', { head: 'b'.repeat(40) })], {
        head: 'b'.repeat(40),
      }),
    ],
  });
  assert.deepEqual(
    decisions.map(d => d.level),
    [
      'blocker',
      'critical',
      'blocker',
      'activity',
      'readiness',
      'silent',
      'blocker',
      'blocker',
    ]
  );
  assert.deepEqual(
    decisions.map(d => d.change),
    ['new', 'update', 'new', 'new', 'new', 'new', 'new', 'new']
  );
});
const alerts = report([
  event('a'),
  event('b', 'failed', { check: 'prod', signal: 'production-failure' }),
  event('c', 'passed', { check: 'merge', signal: 'ready' }),
  event('d', 'passed', { check: 'lint' }),
]);
test('Eastern quiet hours across both DST changes and Focus', () => {
  function routes(at, options = {}) {
    return preview({
      reports: [alerts],
      at: at + ':00.000Z',
      ...options,
    }).decisions.map(d => d.route);
  }
  const active = ['immediate', 'immediate', 'notice', 'feed'];
  const quiet = ['queued', 'queued', 'queued', 'feed'];
  assert.deepEqual(routes('2026-03-08T02:59'), active);
  assert.deepEqual(routes('2026-03-08T03:00'), quiet);
  assert.deepEqual(
    routes('2026-03-08T11:59', { allowCriticalOvernight: true }),
    ['queued', 'immediate', 'queued', 'feed']
  );
  assert.deepEqual(routes('2026-03-08T12:00'), active);
  assert.deepEqual(routes('2026-11-01T02:00'), quiet);
  assert.deepEqual(routes('2026-11-01T12:59'), quiet);
  assert.deepEqual(routes('2026-11-01T13:00'), active);
  assert.deepEqual(
    routes('2026-11-01T13:00', { focus: true, allowCriticalOvernight: true }),
    quiet
  );
});
test('one local weekday digest from outstanding items only, no blind retries', () => {
  const reports = [
    report([
      event('a'),
      event('b', 'passed'),
      event('c', 'requested', { kind: 'review', check: 'review' }),
      event('d', 'requested', { kind: 'review', check: 'review' }),
      event('e', 'failed', { check: 'prod', outcome: 'unknown' }),
      event('f', 'failed', { check: 'prod' }),
      event('g', 'failed', { check: 'build', outcome: 'failed' }),
      event('h', 'failed', { check: 'infra', outcome: 'delivered' }),
      event('i', 'passed', { check: 'qa', signal: 'acceptance' }),
    ]),
  ];
  const at = '2026-03-09T13:00:00.000Z';
  const result = preview({ reports, at, mobile: false });
  assert.equal(result.channel, 'local');
  assert.equal(result.decisions[4].route, 'hold');
  assert.equal(result.decisions[5].outcome, 'unknown');
  assert.equal(result.decisions[6].outcome, 'failed');
  assert.deepEqual(Object.keys(result.digest), [
    'review',
    'intervention',
    'acceptance',
  ]);
  assert.equal(result.digest.review.length, 1);
  assert.deepEqual(
    result.digest.intervention.map(i => i.check),
    ['build']
  );
  for (const overrides of [
    { focus: true },
    { at: '2026-03-08T13:00:00.000Z' },
    { at: '2026-03-09T12:59:00.000Z' },
    { reports: [report([event('a'), event('b', 'passed')])] },
    { reports: [...reports, report([], { state: 'closed' })] },
    { reports: [...reports, report([], { head: 'b'.repeat(40) })] },
  ]) {
    assert.equal(preview({ reports, at, ...overrides }).digest, null);
  }
});
test('invalid input blocks without exposing private fields', () => {
  for (const input of [
    report([event('a', 'failed', { cause: 'ghp_fixture' })]),
    report([event('a', 'failed', { head: 'b'.repeat(40) })]),
    { ...alerts, schemaVersion: 2 },
    { reports: [alerts], at: '2026-03-09' },
    { ...alerts, focus: 'false' },
    report([event('a', 'failed', { outcome: 'ghp_fixture' })]),
  ]) {
    assert.deepEqual(preview(input, 2).openGates, ['input']);
  }
});
test('replaying cumulative watch reports cannot reopen a recovered incident', () => {
  const failed = event('a', 'failed', { outcome: 'delivered' });
  const fixed = event('b', 'passed');
  const result = preview({
    reports: [
      report([failed]),
      report([failed, fixed]),
      report([failed, fixed]),
    ],
  });
  assert.equal(result.decisions.filter(d => d.change === 'recovery').length, 1);
});
test('accepts a delayed pipe from a watch process', async () => {
  const { spawn } = await import('node:child_process');
  const { once } = await import('node:events');
  const child = spawn(process.execPath, [
    import.meta.dirname + '/notifications.mjs',
    '--json',
  ]);
  let stdout = '';
  child.stdout.on('data', chunk => (stdout += chunk));
  const completed = once(child, 'close');
  const timer = setTimeout(() => child.stdin.end(JSON.stringify(alerts)), 200);
  const [code] = await completed;
  clearTimeout(timer);
  assert.equal(code, 0, stdout);
});
