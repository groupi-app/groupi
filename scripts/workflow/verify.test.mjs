import process from 'node:process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'groupi verify ')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, 'work');
  const env = {
    PATH: join(root, 'bin') + ':' + process.env.PATH,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: '1',
    XDG_STATE_HOME: join(root, 'state'),
  };
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.email=a@example.org', '-c', 'user.name=Test', ...args],
      { cwd, env, encoding: 'utf8' }
    ).trim();
  function file(name, data = '', mode = 0o644) {
    const path = join(cwd, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data, { mode });
  }
  for (const path of [
    '.agents/rules/command-policy.json',
    'turbo.json',
    ...[
      '.',
      'convex',
      'packages/web',
      'packages/mobile',
      'packages/shared',
      'packages/portal',
      'packages/sdk',
      'packages/cli',
    ].map(dir => dir + '/package.json'),
  ])
    file(path, readFileSync(join(import.meta.dirname, '../..', path)));
  const version = JSON.parse(
    readFileSync(join(cwd, 'package.json'))
  ).packageManager.split('@')[1];
  file('../bin/package.json', JSON.stringify({ name: 'pnpm', version }));
  file(
    '../bin/bin/pnpm.cjs',
    '#!/bin/sh\necho "$@" >> ../commands\n' +
      'if [ "$*" = "$EDIT" ]; then echo changed > packages/web/view.ts; fi\n' +
      'if [ "$*" = "$BUSY" ]; then echo ECONNRESET; exit 1; fi\n' +
      'if [ "$*" = "$FAIL" ]; then echo "AssertionError: syntheticSecret" >&2; exit 1; fi\n',
    0o755
  );
  symlinkSync('bin/pnpm.cjs', join(root, 'bin/pnpm'));
  for (const tool of ['turbo', 'eslint', 'prettier', 'tsc'])
    file('node_modules/.bin/' + tool, '', 0o755);
  for (const folder of ['convex', 'packages/mobile', 'packages/web']) {
    const dir = join(cwd, folder, 'node_modules/@groupi');
    mkdirSync(dir, { recursive: true });
    symlinkSync(join(cwd, 'packages/shared'), join(dir, 'shared'));
  }
  for (const path of ['pnpm-lock.yaml', 'node_modules/.pnpm/lock.yaml'])
    file(path, "lockfileVersion: '9.0'\nimporters:\n  .: {}\n");
  file('node_modules/.modules.yaml', 'packageManager: pnpm@' + version + '\n');
  for (const name of ['api', 'server', 'dataModel'])
    file('convex/_generated/' + name + '.d.ts', 'export {};');
  for (const name of ['pre-commit', 'commit-msg', 'pre-push']) {
    file('.husky/' + name, 'exit 0');
    file('.husky/_/' + name, 'exit 0', 0o755);
  }
  file('.gitignore', 'node_modules\n.husky/_\n');
  git('init', '-qb', 'feature');
  git('config', 'core.hooksPath', '.husky/_');
  git('add', '.');
  git('commit', '-qm', 'fixture');
  git('branch', 'test');
  function run(...args) {
    const r = spawnSync(
      process.execPath,
      [join(import.meta.dirname, 'verify.mjs'), ...args, '--json'],
      { cwd, env, encoding: 'utf8' }
    );
    assert.ok(r.stdout, r.stderr);
    assert.doesNotMatch(r.stdout, /syntheticSecret/);
    const report = JSON.parse(r.stdout);
    assert.equal(report.exitCode, r.status);
    return report;
  }
  return {
    file,
    run,
    git,
    env,
    commands: () =>
      readFileSync(join(root, 'commands'), 'utf8').trim().split('\n'),
  };
}

test('focused Convex tests require unchanged generated inputs and never confer standard verification', t => {
  const { file, run, commands } = fixture(t);
  const focused = () => run('standard', '--suite', 'convex');
  const report = focused();
  assert.equal(report.exitCode, 0, JSON.stringify(report.openGates));
  assert.equal(report.stage, 'test-only');
  file('convex/schema.ts', 'changed');
  assert.ok(focused().openGates.includes('generation'));
  assert.deepEqual(commands(), ['--filter @groupi/convex test:no-codegen']);
});

test('standard covers downstream failures, keeps assertion evidence and does not retry failures', t => {
  const { file, run, env, commands } = fixture(t);
  file('packages/shared/edit.ts', 'changed');
  env.FAIL = 'test:web';
  const report = run('standard');
  assert.equal(report.exitCode, 1);
  assert.ok(commands().includes('check'));
  assert.ok(commands().includes('check:workspace-source'));
  assert.ok(commands().includes('test:mobile'));
  const failed = report.checks.find(c => c.id === 'test:web');
  assert.equal(failed.attempts.length, 1);
  assert.equal(failed.attempts[0].kind, 'assertion');
});

test('quick reuses passing checks only for identical inputs and results never starts work', t => {
  const { file, run, commands, git } = fixture(t);
  file('packages/web/view.ts', 'A');
  const first = run('quick');
  assert.equal(first.exitCode, 0);
  const original = commands();
  assert.ok(original.includes('--filter @groupi/web type-check'));
  assert.ok(original.some(c => c.startsWith('exec prettier')));
  assert.ok(original.some(c => c.startsWith('exec eslint')));
  assert.equal(run('quick').reusedFrom, first.runId);
  file('packages/web/view.ts', 'B');
  assert.ok(run('results').openGates.includes('stale'));
  assert.deepEqual(commands(), original);
  assert.equal(run('quick').exitCode, 0);
  assert.equal(commands().length, 2 * original.length);
  git('commit', '--allow-empty', '-qm', 'head');
  assert.equal(run('results').exitCode, 2);
});

test('manual claims cannot clear signature drift or stale output gates', t => {
  const { run, file } = fixture(t);
  file('convex/function.ts', 'new signature');
  const blocked = run('standard', '--suite', 'convex');
  assert.equal(blocked.exitCode, 2);
  const attest = [
    'standard',
    '--suite',
    'convex',
    '--generated-for',
    blocked.fingerprint,
  ];
  const claimed = run(...attest);
  assert.equal(claimed.exitCode, 2);
  assert.ok(claimed.openGates.includes('generation'));
  assert.equal(claimed.generationClaimed, true);
  file('convex/_generated/api.d.ts', 'other declarations');
  assert.equal(run(...attest).generationClaimed, false);
});

test('preserves repeated transient failures and blocks reuse when the checkout changes during testing', t => {
  const { env, run } = fixture(t);
  env.BUSY = 'test:web';
  const focused = () => run('standard', '--suite', 'web');
  const report = focused();
  assert.equal(report.exitCode, 1);
  assert.equal(report.checks.find(c => c.id === 'test:web').attempts.length, 2);
  delete env.BUSY;
  env.EDIT = 'test:web';
  assert.ok(focused().openGates.includes('stale'));
});

test('identical failures on a clean base remain failures with a baseline evidence link', t => {
  const { env, run, file } = fixture(t);
  env.FAIL = 'test:web';
  const focused = () => run('standard', '--suite', 'web');
  const baseline = focused();
  file('packages/mobile/change.ts', 'changed');
  const report = focused();
  assert.equal(report.exitCode, 1);
  assert.equal(
    report.checks.find(c => c.id === 'test:web').baseline,
    baseline.runId
  );
});

test('a suite changed to invoke generation is blocked before any child runs', t => {
  const { file, run } = fixture(t);
  const web = JSON.parse(
    readFileSync(join(import.meta.dirname, '../../packages/web/package.json'))
  );
  web.scripts['test:run'] = 'pnpm --filter @groupi/convex test:run';
  file('packages/web/package.json', JSON.stringify(web));
  const report = run('standard', '--suite', 'web');
  assert.ok(report.openGates.includes('test:web'));
});

test('isolated quick run avoids unrelated suites and invalidates on tool or lock changes', t => {
  const { file, run, commands } = fixture(t);
  file('packages/web/view.ts', 'first');
  const start = Date.now();
  assert.equal(run('quick').exitCode, 0);
  t.diagnostic(
    'isolated web fixture with simulated pnpm in ' +
      (Date.now() - start) +
      ' ms'
  );
  assert.ok(!commands().includes('test:mobile'));
  file('node_modules/.bin/tsc', 'new binary');
  assert.equal(run('results').exitCode, 2);
  file('pnpm-lock.yaml', 'changed');
  assert.equal(run('quick').exitCode, 2);
});
