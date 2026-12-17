import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';

function fixture(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'remediation-')));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  function run(cmd, data = {}, code = 0) {
    const [script, ...args] = cmd.split(' ');
    const r = spawnSync(
      process.execPath,
      [join(import.meta.dirname, script + '.mjs'), ...args, '--json'],
      {
        cwd,
        encoding: 'utf8',
        env: { HOME: cwd, XDG_STATE_HOME: cwd },
        input: JSON.stringify(data),
      }
    );
    assert.equal(r.status, code, r.stderr + r.stdout);
    assert.doesNotMatch(r.stdout, /ghp_fixture/);
    return JSON.parse(r.stdout);
  }
  const target = {
    pr: 123,
    owner: 'lead',
    taskId: 'task',
    head: 'a'.repeat(40),
    base: 'b'.repeat(40),
  };
  function observe(overrides = {}) {
    const now = new Date().toISOString();
    Object.assign(target, overrides);
    return run('watch observe --pr 123', {
      ...target,
      repository: 'groupi-app/groupi',
      authorized: true,
      draft: false,
      fork: false,
      state: 'open',
      observedAt: now,
      native: { state: 'active', lastSync: now },
      events: [],
    });
  }
  const holds = new Map();
  function control(cmd, options = {}, code) {
    const scope = cmd.slice(cmd.indexOf(' '));
    const result = run(
      'remediation ' + cmd,
      {
        ...target,
        actor: 'lead',
        reason: 'review',
        workflow: 'checks',
        revoked: false,
        expiresAt: new Date(Date.now() + 60000).toISOString(),
        authority: cmd.replace(' --', '-').replace(' ', ':'),
        holdId: holds.get(scope),
        ...options,
      },
      code
    );
    if (cmd.startsWith('pause ')) holds.set(scope, result.entry.holdId);
    return result;
  }
  return { cwd, run, control, observe };
}

test('global hold dominates PR and workflow holds until explicit reconciliation', t => {
  const { run, control, observe } = fixture(t);
  observe();
  for (const scope of ['--pr 123', '--workflow checks', '--all'])
    control('pause ' + scope);
  const status = () => run('watch status --pr 123').watch;
  assert.equal(status().managed.pause.scope, 'all');
  assert.match(status().managed.nativeControl, /Linked items/);
  control('resume --pr 123', {}, 2);
  control('resume --all', {}, 2);
  observe();
  for (const bad of [
    { revoked: true },
    { owner: 'other' },
    { head: 'c'.repeat(40) },
  ])
    control('resume --all', bad, 2);
  control('resume --all');
  assert.equal(status().managed.pause.scope, 'pr:123');
  control('resume --pr 123');
  assert.equal(status().managed.workflows[0].scope, 'workflow:checks');
  control('resume --workflow checks');
  assert.deepEqual(status().managed.workflows, []);
});

function simulator(t) {
  const { cwd, observe, control } = fixture(t);
  observe();
  const proof = {
    noDuplicates: true,
    noUnauthorized: true,
    pauseVerified: true,
    reconciled: true,
  };
  const simulate = (action, options = {}, code) =>
    control('simulate', { action, authority: action, ...options }, code);
  function promote(stage, options = {}, code) {
    return simulate(
      'activate',
      { stage, proof, authority: 'activate-' + stage, ...options },
      code
    );
  }
  return { cwd, observe, control, simulate, promote };
}
test('incident disables staged simulation and requires manual review, even after clearing the hold', t => {
  const { control, observe, promote, simulate } = simulator(t);
  promote('notify', {}, 2);
  promote('observe');
  promote('notify', { proof: { pauseVerified: true } }, 2);
  promote('notify', { authority: 'activate-observe' }, 2);
  for (const stage of ['notify', 'assist', 'bounded', 'evaluate'])
    assert.equal(promote(stage).mode, stage);
  control('pause --all', { reason: 'incident' });
  observe();
  control('resume --all');
  assert.equal(simulate('status').mode, 'manual');
  observe();
  promote('bounded', {}, 2);
  promote('observe');
});

function bounded(t) {
  const setup = simulator(t);
  for (const stage of ['observe', 'notify', 'assist', 'bounded'])
    setup.promote(stage);
  function attempt(action, id, options = {}, code) {
    return setup.simulate(
      action,
      {
        id,
        result: id,
        job: 'unit',
        step: 'suite',
        cause: 'infra',
        transient: true,
        ciRetries: 0,
        inScope: true,
        access: true,
        ...options,
      },
      code
    );
  }
  return { ...setup, attempt };
}
test('CI shares two retries across revisions and processes. Repairs and pushes have independent limits', t => {
  const { observe, attempt } = bounded(t);
  const options = { ciRetries: 1 };
  attempt('retry', 'first', { ciRetries: null }, 2);
  attempt('retry', 'first', options);
  observe({ head: 'c'.repeat(40) });
  attempt('retry', 'second', options, 2);
  attempt('retry', 'second', {}, 2);
  for (const [action, count] of [
    ['repair', 3],
    ['push', 2],
  ]) {
    for (let i = 0; i < count; i++) attempt(action, action + i, options);
    attempt(action, 'extra', options, 2);
  }
  attempt('retry', 'other', { cause: 'browser' });
  attempt('retry', 'again', { cause: 'BROWSER', result: 'other' }, 2);
  attempt('retry', 'later', { cause: 'browser' }, 2);
});

test('external queues remain pending during holds and require fresh scoped authority on replay', t => {
  const { control, observe, attempt, simulate } = bounded(t);
  for (const scope of ['--workflow checks', '--pr 123', '--all']) {
    control('pause ' + scope);
    for (const action of ['retry', 'push'])
      assert.ok(attempt(action, 'queued', {}, 2).held);
    observe();
    control('resume ' + scope);
    attempt('retry', 'queued', {}, 2);
    observe();
  }
  for (const invalid of [
    { access: false },
    { inScope: false },
    { transient: false },
    { workflow: 'other' },
    { revoked: true },
  ])
    attempt('retry', 'queued', invalid, 2);
  attempt('retry', 'queued');
  attempt('retry', 'queued', { result: 'new' }, 2);
  for (const action of ['reply', 'resolve', 'push', 'merge']) {
    const options = {
      requirementsMet: true,
      review: 'ghp_fixture',
      logs: 'ghp_fixture',
    };
    attempt(action, action, { ...options, authority: 'observe' }, 2);
    if (action === 'merge')
      attempt(action, action, { requirementsMet: false }, 2);
    attempt(action, action, options);
    attempt(action, action, options, 2);
  }
  control('pause --all', { reason: 'incident' });
  const status = simulate('status');
  assert.equal(status.mode, 'manual');
  assert.equal(
    status.activity.filter(e => e.action === 'push' && !e.blocked).length,
    1
  );
});

test('a stale scope grant, expired authority or damaged ledger cannot silently restart work', t => {
  const { control, observe, attempt, cwd } = bounded(t);
  control('pause --all');
  observe();
  control('resume --all', { authority: 'resume-pr:123' }, 2);
  control('resume --all');
  observe();
  attempt('retry', 'first', { expiresAt: '2025-01-01T00:00:00.000Z' }, 2);
  attempt('retry', 'first');
  writeFileSync(
    join(cwd, 'groupi/watches/managed.json'),
    '{"schemaVersion":1,"history":[]}'
  );
  attempt('retry', 'second', {}, 2);
});

test('resume approval cannot be replayed after another pause', t => {
  const { control, observe } = fixture(t);
  observe();
  const approval = {
    holdId: control('pause --all').entry.holdId,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  observe();
  control('resume --all', approval);
  control('pause --all');
  observe();
  control('resume --all', approval, 2);
});
