import process from 'node:process';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const update = {
  owner: 'lead',
  issue: 556,
  pr: null,
  target: 'test',
  status: 'active',
  objective: 'Record milestones',
  decisions: ['Offline inspection'],
  acceptance: ['Check recovery'],
  blockers: [],
  nextAction: 'Review results',
  assignments: [
    {
      owner: 'worker',
      scope: 'scripts/workflow',
      criteria: ['Persist claims'],
      changes: ['Added command'],
      checks: ['Fixture passed'],
      unknowns: ['Live acceptance'],
    },
  ],
  approvals: [],
};
function fixture(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'handoff-')));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {
    HOME: cwd,
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: '1',
    XDG_STATE_HOME: cwd + '-state',
  };
  t.after(() => rmSync(env.XDG_STATE_HOME, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.email=test@example.com', '-c', 'user.name=test', ...args],
      { cwd, env, encoding: 'utf8' }
    ).trim();
  git('init', '-qb', 'test');
  git('remote', 'add', 'origin', 'https://github.com/groupi-app/groupi.git');
  git('commit', '--allow-empty', '-qm', 'private-message');
  git('checkout', '-qb', 'topic');
  function run(input, code = 0, task = 'one', review) {
    const result = spawnSync(
      process.execPath,
      [
        join(import.meta.dirname, 'handoff.mjs'),
        input ? 'update' : 'show',
        '--task',
        task,
        '--json',
        ...(review ? ['--review'] : []),
      ],
      { cwd, env, encoding: 'utf8', input: JSON.stringify(input ?? review) }
    );
    assert.equal(result.status, code, result.stderr + result.stdout);
    assert.doesNotMatch(result.stdout, /private-message|ghp_fixture/);
    return JSON.parse(result.stdout);
  }
  return {
    cwd,
    env,
    run,
    git,
    dir: join(env.XDG_STATE_HOME, 'groupi/tasks/one'),
  };
}
test('resume the latest complete milestone with assignment evidence and inventory association', t => {
  const { run, dir } = fixture(t);
  const first = run(update);
  writeFileSync(join(dir, 'handoffs/unfinished.json.tmp'), '{');
  const report = run();
  assert.deepEqual(report.milestone.assignments, update.assignments);
  assert.equal(report.milestone.id, first.milestone.id);
  assert.equal(
    JSON.parse(readFileSync(join(dir, 'association.json'))).issue,
    556
  );
  assert.ok(report.readiness.openGates.includes('standard'));
});
test('one coordinator owns an issue, overlapping scopes and stale writes cannot overwrite progress', t => {
  const { run } = fixture(t);
  const previousId = run(update).milestone.id;
  run({ ...update, owner: 'second' }, 2, 'other');
  const retry = { ...update, previousId, nextAction: 'Integrate' };
  run(
    {
      ...retry,
      assignments: [
        ...update.assignments,
        { ...update.assignments[0], owner: 'second', scope: 'scripts' },
      ],
    },
    2
  );
  run(retry);
  run({ ...update, previousId }, 2);
  assert.equal(run().milestone.nextAction, 'Integrate');
});
test('reject unstructured input and credential-like content before checkpointing', t => {
  const { run } = fixture(t);
  run({ ...update, logs: 'private-message' }, 2);
  run({ ...update, nextAction: 'ghp_fixture' }, 2);
  run({ ...update, assignments: [{ owner: 'worker', scope: 'web' }] }, 2);
  run(undefined, 2);
});
test('resume compares independent observations, never grants authority and invalidates changed revisions', t => {
  const { run, git } = fixture(t);
  const approval = {
    reference: 'changeset-12',
    scope: 'changeset',
    target: 'batch-1',
    constraints: 'Local only',
    head: git('rev-parse', 'HEAD'),
    expiresAt: '2099-05-01T00:00:00.000Z',
    revoked: false,
  };
  const first = run({ ...update, approvals: [approval] });
  assert.equal(first.authority.references[0].status, 'unverified');
  const review = (changes = {}, code = 0) =>
    run(undefined, code, 'one', [{ ...approval, ...changes }]);
  assert.equal(review().authority.references[0].status, 'matched');
  assert.equal(
    review({ revoked: true }).authority.references[0].status,
    'revoked'
  );
  assert.equal(
    review({ scope: 'publish' }).authority.references[0].status,
    'changed'
  );
  assert.equal(
    review({ target: 'batch-2' }).authority.references[0].status,
    'changed'
  );
  assert.equal(
    review({ expiresAt: '2000-01-01T00:00:00.000Z' }).authority.references[0]
      .status,
    'expired'
  );
  git('commit', '--allow-empty', '-qm', 'revision');
  const resumed = review({}, 2);
  assert.equal(resumed.authority.references[0].status, 'stale');
  assert.equal(resumed.authority.granted, false);
  assert.equal(resumed.readiness.locallyVerified, false);
  assert.deepEqual(resumed.openGates, ['revision']);
});
test('parallel coordinators cannot claim the same issue or write overlapping paths in one checkout', async t => {
  const { run, cwd, env } = fixture(t);
  const claim = task =>
    new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          join(import.meta.dirname, 'handoff.mjs'),
          'update',
          '--task',
          task,
          '--json',
        ],
        { cwd, env }
      );
      child.on('error', reject);
      child.on('close', resolve);
      child.stdin.end(JSON.stringify({ ...update, owner: task }));
    });
  assert.deepEqual(
    (await Promise.all([claim('lead'), claim('second')])).sort(),
    [0, 2]
  );
  run({ ...update, issue: 600 }, 2, 'third');
});
test('an update cannot silently broaden or revive an existing approval reference', t => {
  const { run, git } = fixture(t);
  const revoked = {
    reference: 'approval-1',
    scope: 'changeset',
    target: 'batch-1',
    constraints: 'Local only',
    head: git('rev-parse', 'HEAD'),
    expiresAt: '2099-05-01T00:00:00.000Z',
    revoked: true,
  };
  const previousId = run({ ...update, approvals: [revoked] }).milestone.id;
  run(
    {
      ...update,
      previousId,
      approvals: [{ ...revoked, scope: 'publish', revoked: false }],
    },
    2
  );
});
