import process from 'node:process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  realpathSync,
  cpSync,
  rmSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

function pilot(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'T3 pilot ')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const main = join(root, 'project');
  const linked = join(root, 'task');
  const env = {
    HOME: root,
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: '1',
    GROUPI_TRUSTED: main,
  };
  cpSync(resolve(import.meta.dirname, '..'), join(main, 'scripts'), {
    recursive: true,
  });
  const git = (cwd, ...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', ...args],
      { cwd, env, encoding: 'utf8' }
    ).trim();
  for (const file of [
    'package.json',
    'turbo.json',
    '.agents/rules/command-policy.json',
    'convex/package.json',
    ...['web', 'shared', 'portal', 'sdk', 'mobile', 'cli'].map(
      name => 'packages/' + name + '/package.json'
    ),
  ])
    cpSync(resolve(import.meta.dirname, '../..', file), join(main, file));
  git(main, 'init', '-qb', 'test');
  git(main, 'add', '.');
  git(main, 'commit', '-qm', 'first');
  git(main, 'update-ref', 'refs/remotes/origin/test', 'HEAD');
  git(main, 'worktree', 'add', '-q', '-b', 'task', linked);
  git(linked, 'commit', '-qm', 'second', '--allow-empty');
  const head = cwd => git(cwd, 'rev-parse', 'HEAD');
  const run = (action, input) =>
    spawnSync('/bin/sh', ['-c', action], {
      cwd: main,
      env,
      input,
      encoding: 'utf8',
    });
  return { main, linked, head, run };
}
test('Doctor at kickoff identifies each selected revision and reports skipped setup', t => {
  const { main, linked, head, run } = pilot(t);
  for (const path of [main, linked]) {
    const result = run('node scripts/workflow/t3.mjs doctor', path + '\n');
    assert.equal(result.status, 2, result.stderr);
    assert.ok(result.stdout.includes(path));
    assert.ok(result.stdout.includes(head(path)));
    assert.match(result.stdout, /Setup pending/);
    assert.match(result.stdout, /dependencies/);
  }
});
test('Initialize needs independent review and preserves setup protections', t => {
  const { linked, head, run } = pilot(t);
  const command = 'node scripts/workflow/t3.mjs initialize';
  for (const approval of ['', 'task stale', 'wrong ' + head(linked)]) {
    const result = run(command, linked + '\n' + approval + '\n');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Authorization/);
  }
  const retry = run(command, linked + '\ntask ' + head(linked) + '\n');
  assert.equal(retry.status, 2);
  assert.match(retry.stdout, /Setup pending/);
  assert.match(retry.stdout, /Review Git metadata/);
});
test('Repair previews only one selected step under the same trust checks', t => {
  const { linked, head, run } = pilot(t);
  const command = 'node scripts/workflow/t3.mjs repair';
  const review = linked + '\ntask ' + head(linked) + '\n';
  const invalid = run(command, review + 'all\n');
  assert.equal(invalid.status, 2);
  assert.match(invalid.stderr, /step/);
  const preview = run(command, review + 'hooks\n');
  assert.equal(preview.status, 2);
  assert.match(preview.stdout, /Review Git metadata/);
  assert.doesNotMatch(preview.stdout, /Apply/);
});
test('Imported actions select a linked checkout and run offline without lifecycle hooks', t => {
  const { linked, head, run } = pilot(t);
  const config = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../t3.json'))
  );
  assert.deepEqual(Object.keys(config).sort(), [
    '$schema',
    'defaultThreadEnvMode',
    'scripts',
  ]);
  assert.equal(config.defaultThreadEnvMode, 'worktree');
  const expected = [
    'doctor',
    'initialize',
    'repair',
    'quick',
    'standard',
    'pr',
    'results',
    'convex',
    'web',
    'mobile',
    'shared',
    'all',
    'runtime',
    'branch',
    'changeset',
  ];
  assert.deepEqual(
    config.scripts.map(s => s.command.split(' ').at(-1)).sort(),
    expected.sort()
  );
  for (const script of config.scripts) {
    const { command, name } = script;
    assert.deepEqual(Object.keys(script).sort(), ['command', 'name']);
    const action = command.split(' ').at(-1);
    assert.equal(
      command,
      'node "${GROUPI_TRUSTED:?Set GROUPI_TRUSTED to the reviewed tooling root}/scripts/workflow/t3.mjs" ' +
        action
    );
    if (['convex', 'web', 'mobile', 'shared', 'all'].includes(action))
      assert.match(name, /Focused/);
    const result = run(
      command,
      linked + '\ntask ' + head(linked) + '\nhooks\n'
    );
    assert.ok(
      [0, 2].includes(result.status),
      name + result.stdout + result.stderr
    );
    assert.ok(result.stdout.includes(linked), name);
    assert.ok(result.stdout.includes(head(linked)), name);
    assert.match(
      result.stdout,
      /\[(blocked|repairable|ready|unverified|warning|not-applicable)\]/,
      name + result.stdout
    );
  }
});
test('A stale terminal Git override cannot redirect the selected action', t => {
  const { main, linked, head, run } = pilot(t);
  const result = run(
    'GIT_DIR=.git node scripts/workflow/t3.mjs branch',
    linked + '\ntask ' + head(linked) + '\n'
  );
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Git environment/);
  assert.ok(!result.stdout.includes(main));
});

test('Manual handoff retries require explicit selection and propagate missing or recovered state without Rex', t => {
  const { main, linked, head, run } = pilot(t);
  const task = 'pilot';
  const command = 'node scripts/workflow/t3.mjs handoff';
  const select = path =>
    path + '\n' + (path === main ? 'test' : 'task') + ' ' + head(path) + '\n';
  assert.equal(run(command, select(linked)).status, 2);
  const missing = run(command, select(linked) + task + '\n');
  assert.equal(missing.status, 2);
  assert.match(missing.stdout, /\[blocked\] handoff/);
  const remote = run(
    'git remote add origin https://github.com/groupi-app/groupi.git'
  );
  assert.equal(remote.status, 0, remote.stderr);
  const saved = run(
    'cd "$GROUPI_TRUSTED/../task" && node "$GROUPI_TRUSTED/scripts/workflow/handoff.mjs" update --task pilot --json',
    JSON.stringify({
      owner: 'lead',
      issue: 557,
      pr: null,
      target: 'test',
      status: 'active',
      objective: 'Recover task',
      decisions: [],
      acceptance: ['Retry'],
      blockers: [],
      nextAction: 'Review pilot',
      assignments: [],
      approvals: [],
    })
  );
  assert.equal(saved.status, 0, saved.stdout);
  for (const path of [linked, main, linked]) {
    const result = run(command, select(path) + task + '\n');
    assert.equal(result.status, path === linked ? 0 : 2, result.stdout);
    assert.equal(result.stdout.includes('Review pilot'), path === linked);
  }
});
