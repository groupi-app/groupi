import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateCleanup } from './cleanup-simulation.mjs';

const now = Date.parse('2026-12-17T00:00:00Z');
const old = '2026-10-01T00:00:00Z';
function fixture(name = 'a') {
  const checkout = '/fixtures/' + name;
  const identity = {
    checkout,
    id: name.repeat(64),
    branch: 'codex/' + name,
    host: 'fixture',
    commonDir: '/fixtures/main/.git',
    repository: 'groupi-app/groupi',
    head: 'd'.repeat(40),
    baseSha: 'e'.repeat(40),
    target: 'test',
  };
  const operation = ['git', 'worktree', 'remove', '--', checkout];
  const plan = {
    stage: 'worktree-plan',
    schemaVersion: 1,
    runId: name,
    exitCode: 0,
    openGates: [],
    observedAt: new Date(now - 1000).toISOString(),
    identity,
    operation,
    statusFingerprint: 'e'.repeat(64),
    locked: false,
    pinned: false,
    pathStatus: 'present',
    dirty: false,
    unpublished: 0,
    authorized: false,
    risks: [],
    ignored: { categories: [], fingerprint: '1'.repeat(64) },
    activity: {
      tasks: [
        { taskId: name, status: 'completed', updatedAt: old, target: 'test' },
      ],
      sessions: [],
      lastActivityAt: old,
      commitAt: old,
      inactiveDays: 77,
      processStatus: 'idle',
    },
    pr: {
      status: 'merged',
      number: 41,
      mergeCommit: 'c'.repeat(40),
      mergedAt: old,
      updatedAt: old,
    },
    review: 'review merged work',
  };
  const snapshot = {
    plan,
    owner: 501,
    fileId: name,
    canonicalPath: checkout,
    symlink: false,
    primary: false,
  };
  const current = globalThis.structuredClone(snapshot);
  current.plan.observedAt = new Date(now).toISOString();
  current.plan.runId = 'fresh-' + name;
  const approval = {
    approved: true,
    snapshot: globalThis.structuredClone(snapshot),
  };
  return { snapshot, current, approval };
}

function run(requests, options = {}) {
  const git = {
    registrations: [...requests.map(r => r.current), 'unrelated stale'],
    branches: ['codex/a'],
    sessions: ['busy elsewhere'],
    caches: ['shared'],
    conversations: ['thread'],
  };
  return simulateCleanup({ enabled: true, now, git, requests, ...options });
}

test('only the explicitly selected checkout changes in simulated Git', () => {
  const a = fixture();
  const report = run([a]);
  assert.equal(report.exitCode, 0);
  assert.equal(report.stage, 'cleanup-simulation');
  assert.deepEqual(report.commands, [
    ['git', 'worktree', 'remove', '--', '/fixtures/a'],
  ]);
  assert.deepEqual(report.git, {
    registrations: ['unrelated stale'],
    branches: ['codex/a'],
    sessions: ['busy elsewhere'],
    caches: ['shared'],
    conversations: ['thread'],
  });
});

test('defaults off and requires explicit approval of the exact target and operation', () => {
  for (const mutate of [
    a => delete a.approval,
    a => (a.approval.approved = false),
    a => (a.approval = fixture('b').approval),
    a => a.approval.snapshot.plan.operation.push('--force'),
    a => (a.approval.snapshot.plan.runId = 'older'),
    a => {
      for (const s of [a.snapshot, a.current, a.approval.snapshot])
        s.plan.operation = ['git', 'worktree', 'prune'];
    },
    a => {
      for (const s of [a.snapshot, a.current, a.approval.snapshot])
        s.plan.operation.splice(3, 0, '--force');
    },
  ]) {
    const a = fixture();
    mutate(a);
    assert.equal(run([a]).exitCode, 2);
    assert.deepEqual(run([a]).commands, []);
  }
  assert.equal(run([fixture()], { enabled: undefined }).exitCode, 2);
  assert.equal(run([fixture()], { now: now + 60001 }).exitCode, 2);
});

test('re-resolves each entire snapshot and refuses drift, replay and uncertainty', () => {
  for (const change of [
    s => s.owner++,
    s => (s.symlink = true),
    s => (s.fileId = 'replacement'),
    s => (s.plan.statusFingerprint = 'a'.repeat(64)),
    s => (s.plan.identity.head = '1'.repeat(40)),
    s => (s.plan.activity.processStatus = 'busy'),
    s => s.plan.pr.number++,
    s => (s.plan.activity.tasks[0].taskId = 'new-owner'),
    s => (s.plan.runId = 'a'),
    s => (s.plan.observedAt = old),
  ]) {
    const a = fixture();
    change(a.current);
    assert.deepEqual(run([a]).commands, []);
  }
  for (const change of [
    s => delete s.owner,
    s => (s.symlink = true),
    s => (s.primary = true),
    s => (s.plan.locked = true),
    s => (s.plan.pinned = null),
    s => s.plan.risks.push('uncertain'),
    s => s.plan.ignored.categories.push('environment'),
    s => (s.plan.activity.processStatus = 'unknown'),
    s => (s.plan.identity.checkout = '/fixtures/../a'),
    s => (s.plan.pr.status = 'unknown'),
  ]) {
    const a = fixture();
    [a.snapshot, a.current, a.approval.snapshot].forEach(change);
    assert.deepEqual(run([a]).commands, []);
  }
  const a = fixture();
  assert.deepEqual(run([a, a]).commands, []);
  assert.deepEqual(run([a], { git: { registrations: [] } }).commands, []);
});

test('missing registrations stay pending manual review', () => {
  const a = fixture();
  for (const s of [a.snapshot, a.current, a.approval.snapshot]) {
    s.plan.pathStatus = 'missing';
    s.plan.operation = null;
  }
  const report = run([a]);
  assert.match(report.checks[0].reason, /manual review/);
  assert.deepEqual(report.commands, []);
});

test('partial failure stops subsequent actions and blocks replay until reconciliation', () => {
  const a = fixture(),
    b = fixture('b'),
    c = fixture('c');
  const report = run([a, b, c], { failureAt: 1 });
  assert.equal(report.exitCode, 1);
  assert.deepEqual(
    report.checks.map(c => c.status),
    ['ready', 'failed', 'blocked']
  );
  assert.deepEqual(report.git.registrations, [
    b.current,
    c.current,
    'unrelated stale',
  ]);
  assert.deepEqual(run([b, c], { git: report.git }).commands, []);
  assert.deepEqual(
    run([b, c], { git: report.git, reconciled: true }).commands,
    []
  );
  for (const r of [b, c]) {
    r.snapshot.plan.runId += '-retry';
    r.approval.snapshot = globalThis.structuredClone(r.snapshot);
  }
  // A different proposal ID cannot substitute for a post-failure observation.
  assert.equal(run([b, c], { git: report.git, reconciled: true }).exitCode, 2);
  const refreshed = globalThis.structuredClone(report.git);
  for (const [i, r] of [b, c].entries()) {
    r.snapshot.plan.observedAt = new Date(now + 1000).toISOString();
    r.approval.snapshot = globalThis.structuredClone(r.snapshot);
    refreshed.registrations[i].plan.observedAt = new Date(
      now + 2000
    ).toISOString();
    refreshed.registrations[i].plan.runId += '-retry';
  }
  assert.equal(
    run([b, c], { git: refreshed, now: now + 2000, reconciled: true }).exitCode,
    0
  );
});

test('reconciling a subset never revives old approvals for skipped targets', () => {
  const a = fixture(),
    b = fixture('b');
  const { git } = run([a, b], { failureAt: 0 });
  for (const r of git.registrations.slice(0, 2)) {
    r.plan.observedAt = new Date(now + 2000).toISOString();
    r.plan.runId += '-fresh';
  }
  b.snapshot.plan.runId += '-new';
  b.snapshot.plan.observedAt = new Date(now + 1000).toISOString();
  b.approval.snapshot = globalThis.structuredClone(b.snapshot);
  const retry = run([b], { git, reconciled: true, now: now + 2000 });
  assert.equal(retry.exitCode, 0);
  const replay = run([a], { git: retry.git, now: now + 2000 });
  assert.equal(replay.exitCode, 2);
  assert.deepEqual(replay.commands, []);
});
