import process from 'node:process';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  realpathSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'groupi doctor ')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo');
  mkdirSync(cwd);
  const env = {
    HOME: root,
    PATH: join(root, 'bin'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ALLOW_PROTOCOL: '',
    SYNTHETIC_SECRET: 'do-not-emit',
  };
  function file(path, data = '', mode = 0o644) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), data, { mode });
  }
  const git = (...args) =>
    execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  mkdirSync(env.PATH);
  symlinkSync(
    execFileSync('which', ['git'], { encoding: 'utf8' }).trim(),
    join(env.PATH, 'git')
  );
  git('init', '-q', '-b', 'test');
  file(
    'package.json',
    JSON.stringify({ name: 'groupi', packageManager: 'pnpm@10.12.1' })
  );
  git('add', '.');
  git(
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-qm',
    'fixture'
  );
  function run(args = ['--json'], dir = cwd) {
    const result = spawnSync(
      process.execPath,
      [join(import.meta.dirname, 'doctor.mjs'), ...args],
      { cwd: dir, env, encoding: 'utf8' }
    );
    assert.doesNotMatch(result.stdout + result.stderr, /do-not-emit/);
    assert.equal(result.stderr, '');
    return result;
  }
  return { cwd, git, file, run, env };
}

test('offline checkout reports missing tools and dependencies without installing', t => {
  const { run, cwd, git } = fixture(t);
  const { stdout, status } = run(['--quiet', '--json']);
  assert.equal(status, 2);
  const report = JSON.parse(stdout);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.identity.checkout, cwd);
  assert.equal(report.identity.head, git('rev-parse', 'HEAD'));
  assert.equal(report.identity.branch, 'test');
  assert.ok(report.openGates.includes('pnpm'));
  assert.ok(report.openGates.includes('dependencies'));
  assert.equal(git('status', '--porcelain'), '');
});

function healthy(t) {
  const f = fixture(t);
  const { file, cwd, git, env } = f;
  file(
    '../pnpm/package.json',
    JSON.stringify({ name: 'pnpm', version: '10.12.1' })
  );
  const trap = '#!/bin/sh\necho "$SYNTHETIC_SECRET"\n: > invoked\nexit 1\n';
  file('../pnpm/bin/pnpm.cjs', trap, 0o755);
  symlinkSync('../pnpm/bin/pnpm.cjs', join(env.PATH, 'pnpm'));
  for (const tool of ['turbo', 'eslint', 'prettier', 'tsc'])
    file('node_modules/.bin/' + tool, trap, 0o755);
  for (const name of ['pnpm-lock.yaml', 'node_modules/.pnpm/lock.yaml'])
    file(name, "lockfileVersion: '9.0'\nimporters:\n  .: {}\n");
  file('node_modules/.modules.yaml', 'packageManager: pnpm@10.12.1\n');
  file('packages/shared/package.json', '{"name":"@groupi/shared"}');
  for (const folder of ['convex', 'packages/mobile', 'packages/web']) {
    const dir = join(cwd, folder, 'node_modules/@groupi');
    mkdirSync(dir, { recursive: true });
    symlinkSync(join(cwd, 'packages/shared'), join(dir, 'shared'));
  }
  for (const hook of ['pre-commit', 'commit-msg', 'pre-push']) {
    file('.husky/' + hook, trap);
    file('.husky/_/' + hook, trap, 0o755);
  }
  git('config', 'core.hooksPath', '.husky/_');
  git('add', '.husky/pre-commit', '.husky/commit-msg', '.husky/pre-push');
  return f;
}

test('healthy workspace uses installed executables without invoking them', t => {
  const { run, git } = healthy(t);
  const before = git('status', '--porcelain');
  const { status, stdout } = run();
  assert.equal(status, 0, stdout);
  const report = JSON.parse(stdout);
  for (const id of [
    'git',
    'node',
    'pnpm',
    'dependencies',
    'workspace-links',
    'hooks',
    'hook-sources',
  ])
    assert.equal(report.checks.find(c => c.id === id)?.status, 'ready', id);
  assert.equal(git('status', '--porcelain'), before);
});

test('detached linked checkout identifies its own revision and warns about branch work', t => {
  const { cwd, git, run } = fixture(t);
  const linked = join(cwd, '../linked');
  git('worktree', 'add', '-q', '--detach', linked);
  const report = JSON.parse(run(['--json'], linked).stdout);
  assert.equal(report.identity.checkout, linked);
  assert.equal(report.identity.commonDir, join(cwd, '.git'));
  assert.equal(report.identity.branch, null);
  assert.equal(report.checks.find(c => c.id === 'branch')?.status, 'warning');
});

test('custom hooks need executable files and never get replaced', t => {
  const { git, run, file } = healthy(t);
  git('config', 'core.hooksPath', 'private-do-not-emit');
  file('private-do-not-emit/pre-push', 'exit 1');
  const { stdout, status } = run(['--quiet', '--explain']);
  assert.equal(status, 2);
  assert.match(stdout, /repairable.*pre-push/);
  assert.match(stdout, /core.hooksPath/);
  assert.doesNotMatch(stdout, /\[ready\]/);
  for (const hook of ['pre-commit', 'commit-msg', 'pre-push'])
    file('.hooks/' + hook, 'exit 1', 0o755);
  git('config', 'core.hooksPath', '.hooks');
  const report = JSON.parse(run().stdout);
  assert.equal(report.exitCode, 0);
  assert.equal(report.checks.find(c => c.id === 'hooks').status, 'warning');
  assert.equal(git('config', 'core.hooksPath'), '.hooks');
});

test('unsupported options do not silently claim offline checks covered a profile', t => {
  const { run } = healthy(t);
  const result = run(['--json', '--do-not-emit']);
  assert.equal(result.status, 2);
  assert.ok(JSON.parse(result.stdout).openGates.includes('arguments'));
});

test('failure and internal error take precedence and preserve all open gates', async () => {
  const { createReport } = await import('./report.mjs');
  const checks = [
    { id: 'a', status: 'repairable', required: true },
    { id: 'b', status: 'failed' },
    { id: 'c', status: 'error' },
  ];
  assert.equal(
    createReport({ stage: 'verify', checks: checks.slice(0, 2) }).exitCode,
    1
  );
  const report = createReport({ stage: 'verify', checks });
  assert.equal(report.exitCode, 3);
  assert.deepEqual(report.openGates, ['a', 'b', 'c']);
  assert.equal(
    createReport({
      stage: 'verify',
      checks: [{ id: 'd', status: 'cancelled' }],
    }).exitCode,
    2
  );
});

test('unexpected probe failure is sanitized and retains completed checks', t => {
  const { file, run, env } = fixture(t);
  file('../bin/fake-git', '#!/bin/sh\necho /do-not-emit/nonexistent\n', 0o755);
  env.PATH = join(env.HOME, 'fake');
  mkdirSync(env.PATH);
  symlinkSync('../bin/fake-git', join(env.PATH, 'git'));
  const result = run(['--json', '--invalid']);
  assert.equal(result.status, 3);
  assert.deepEqual(JSON.parse(result.stdout).openGates, [
    'arguments',
    'internal',
  ]);
});

test('hook environment cannot redirect a probe into a different checkout', t => {
  const other = fixture(t);
  const { env, cwd, run } = healthy(t);
  env.GIT_DIR = join(other.cwd, '.git');
  env.GIT_WORK_TREE = other.cwd;
  env.GIT_INDEX_FILE = join(other.cwd, '.git/index');
  const report = JSON.parse(run(['--json'], join(cwd, 'packages/web')).stdout);
  assert.equal(report.identity.checkout, cwd);
  assert.equal(report.exitCode, 0);
});

test('web and shared checks are offline and independent of native and signed-in acceptance', t => {
  const { run, file, git, env } = healthy(t);
  env.NEXT_PUBLIC_CONVEX_URL = 'do-not-emit';
  file('packages/web/.env.local', 'NEXT_PUBLIC_CONVEX_SITE_URL=do-not-emit');
  for (const tool of [
    'curl',
    'xcrun',
    'xcodebuild',
    'rex',
    'gh',
    'workmux',
    't3',
  ])
    file('../bin/' + tool, '#!/bin/sh\n: > invoked\n', 0o755);
  const before = git('status', '--porcelain');
  const result = run(['--json', '--web', '--shared', '--web']);
  assert.equal(result.status, 0);
  const { checks } = JSON.parse(result.stdout);
  assert.equal(new Set(checks.map(c => c.id)).size, checks.length);
  assert.ok(!checks.some(c => c.id.startsWith('mobile')));
  assert.equal(checks.find(c => c.id === 'signed-in').status, 'blocked');
  assert.equal(
    checks.filter(
      c => c.id.startsWith('config.NEXT_PUBLIC') && c.status === 'ready'
    ).length,
    2
  );
  assert.equal(checks.find(c => c.id === 'generated-types').status, 'blocked');
  assert.equal(checks.find(c => c.id === 'shared').status, 'ready');
  assert.equal(git('status', '--porcelain'), before);
});

test('all profiles expose independent native, PR and backend gaps without running tools', t => {
  const { file, git, run } = healthy(t);
  for (const tool of [
    'xcrun',
    'xcodebuild',
    'gh',
    'adb',
    'simctl',
    'curl',
    'expo',
  ])
    file('../bin/' + tool, '#!/bin/sh\n: > invoked\n', 0o755);
  const before = git('status', '--porcelain');
  const { checks } = JSON.parse(run(['--all', '--json']).stdout);
  for (const id of [
    'mobile.device',
    'mobile.build',
    'mobile.accessibility',
    'backend.source',
    'backend.health',
    'pr.changeset',
    'tool.gh',
    'config.EXPO_PUBLIC_CONVEX_URL',
    'config.CONVEX_DEPLOYMENT',
  ])
    assert.ok(
      checks.some(c => c.id === id),
      id
    );
  assert.equal(checks.find(c => c.id === 'mobile.device').status, 'unverified');
  assert.equal(git('status', '--porcelain'), before);
});

// In-process checks need the same pinned pnpm and Git configuration as run().
function onlineFixture(t) {
  const f = healthy(t);
  const original = process.env;
  t.after(() => {
    process.env = original;
  });
  process.env = { ...f.env };
  return f;
}

test('authorized preview refresh reports public evidence independently and sanitizes failures', async t => {
  const { git, cwd } = onlineFixture(t);
  const { diagnoseOnline } = await import('./doctor.mjs');
  const sha = git('rev-parse', 'HEAD');
  const backend = 'https://expected.convex.cloud';
  const args = [
    '--web',
    '--online',
    '--url=https://test.groupi.gg',
    '--backend=' + backend,
    '--sha=' + sha,
  ];
  const config = { commit: sha, convexUrl: backend, environment: 'preview' };
  for (const [change, pattern] of [
    [{ commit: 'bad' }, /commit/],
    [{ convexUrl: 'https://other.convex.cloud' }, /backend/],
    [null, /timed out/],
    [{}, null],
  ]) {
    let calls = 0;
    const result = await diagnoseOnline(cwd, args, async (url, options) => {
      calls++;
      assert.equal(options.redirect, 'error');
      if (!change)
        throw new globalThis.DOMException('do-not-emit', 'TimeoutError');
      return globalThis.Response.json(
        calls === 1 ? { ...config, ...change } : { status: 'ok' }
      );
    });
    assert.doesNotMatch(JSON.stringify(result), /do-not-emit/);
    assert.equal(calls, pattern ? 1 : 2);
    assert.equal(result.identity.previewOrigin, 'https://test.groupi.gg');
    assert.equal(result.identity.backendOrigin, backend);
    assert.equal(result.identity.ownership, 'unverified');
    const get = id => result.checks.find(c => c.id === id);
    if (pattern) {
      assert.match(get('web.preview').reason, pattern);
      assert.equal(result.exitCode, 2);
    } else {
      assert.equal(result.exitCode, 0);
      assert.equal(get('backend.health').status, 'ready');
      assert.ok(get('backend.health').evidenceAgeMs >= 0);
      assert.equal(get('backend.source').status, 'unverified');
      assert.equal(get('signed-in').status, 'blocked');
    }
  }
});

test('invalid targets and missing online authorization never contact a service', async t => {
  const { cwd, git, run } = onlineFixture(t);
  const { diagnoseOnline } = await import('./doctor.mjs');
  let calls = 0;
  const args = [
    '--pr',
    '--sha=' + git('rev-parse', 'HEAD'),
    '--backend=https://expected.convex.cloud',
  ];
  for (const target of [
    ['--url=https://test.groupi.gg'],
    ['--online', '--url=https://do-not-emit@test.groupi.gg'],
    ['--online', '--url=https://127.0.0.1'],
    ['--online', '--url=https://test.groupi.gg', '--invalid'],
  ]) {
    const report = await diagnoseOnline(
      cwd,
      [...args, ...target],
      () => calls++
    );
    assert.equal(report.exitCode, 2);
    assert.doesNotMatch(JSON.stringify(report), /do-not-emit/);
    assert.equal(report.identity.previewOrigin, undefined);
    assert.equal(report.identity.backendOrigin, undefined);
  }
  assert.equal(calls, 0);
  assert.equal(run(['--json', '--pr', '--online']).status, 2);
});

test('generated declarations distinguish HEAD provenance from live schema proof', t => {
  const { git, file, run } = fixture(t);
  for (const name of ['api', 'server', 'dataModel'])
    file('convex/_generated/' + name + '.d.ts', 'export {};');
  git('add', 'convex/_generated');
  git(
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-qm',
    'types'
  );
  const types = () =>
    JSON.parse(run(['--backend', '--json']).stdout).checks.find(
      c => c.id === 'generated-types'
    );
  assert.match(types().reason, /match HEAD/);
  file('convex/_generated/api.d.ts', 'do-not-emit');
  assert.match(types().reason, /differ from HEAD/);
});
