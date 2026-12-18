import process from 'node:process';
import { setTimeout } from 'node:timers';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import {
  mkdtempSync,
  realpathSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  symlinkSync,
  existsSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';

function fixture(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'setup test ')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cwd = join(home, 'checkout');
  const env = {
    HOME: home,
    PATH: join(home, 'bin') + ':/usr/bin:/bin',
    GIT_CONFIG_NOSYSTEM: '1',
    XDG_STATE_HOME: join(home, 'state'),
  };
  function file(path, data = '', mode = 0o644) {
    const dest = join(cwd, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, data, { mode });
  }
  const git = (...args) =>
    execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  file(
    'package.json',
    JSON.stringify({
      name: 'groupi',
      packageManager: 'pnpm@10.12.1',
      scripts: {
        prepare: 'husky',
        'check:workspace-source': 'node scripts/check-workspace-source.mjs',
      },
    })
  );
  file('scripts/check-workspace-source.mjs');
  file('pnpm-workspace.yaml', "packages:\n  - 'packages/*'\n  - 'convex'\n");
  file('pnpm-lock.yaml', 'importers:\n');
  for (const dir of [
    'convex',
    'packages/mobile',
    'packages/web',
    'packages/shared',
  ])
    file(dir + '/package.json', '{}');
  for (const hook of ['pre-commit', 'commit-msg', 'pre-push'])
    file('.husky/' + hook, 'exit 0');
  file('.gitignore', 'node_modules/\n.husky/_/\n');
  git('init', '-q', '-b', 'task');
  git('remote', 'add', 'origin', 'https://github.com/groupi-app/groupi.git');
  git('config', 'core.hooksPath', '.husky/_');
  function commit() {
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
  }
  commit();
  file(
    '../husky',
    readFileSync(join(import.meta.dirname, 'fixtures/husky-9.1.7/husky'))
  );
  file('../tool/package.json', '{"name":"pnpm","version":"10.12.1"}');
  file(
    '../tool/bin/pnpm',
    `#!/bin/sh
set -eu
echo "$*" >> ../calls
if [ "$*" = check:workspace-source ]; then exit 0; fi
test "$*" = 'install --frozen-lockfile'
test "$HUSKY" = 0
test "$npm_config_ignore_scripts" = true
mkdir -p node_modules/.pnpm node_modules/.bin node_modules/husky
echo 'packageManager: pnpm@10.12.1' > node_modules/.modules.yaml
cp ../husky node_modules/husky/husky
cp pnpm-lock.yaml node_modules/.pnpm/lock.yaml
if test -f ../offline; then echo secret >&2; exit 1; fi
if test -f ../slow; then sleep 2; fi
for tool in turbo eslint prettier tsc; do touch node_modules/.bin/$tool; chmod +x node_modules/.bin/$tool; done
for dir in convex packages/mobile packages/web; do
mkdir -p $dir/node_modules/@groupi
test -L $dir/node_modules/@groupi/shared || ln -s "$PWD/packages/shared" $dir/node_modules/@groupi/shared
done
`,
    0o755
  );
  mkdirSync(join(home, 'bin'));
  symlinkSync('../tool/bin/pnpm', join(home, 'bin/pnpm'));
  const command = (...args) => [
    join(import.meta.dirname, 'setup.mjs'),
    ...args,
    '--checkout',
    cwd,
    '--branch',
    'task',
    '--trusted-head',
    git('rev-parse', 'HEAD'),
    '--json',
  ];
  function run(...args) {
    const result = spawnSync(process.execPath, command(...args), {
      env,
      cwd,
      encoding: 'utf8',
    });
    assert.equal(result.stderr, '');
    const report = JSON.parse(result.stdout);
    assert.equal(result.status, report.exitCode);
    return report;
  }
  const calls = () =>
    existsSync(join(home, 'calls'))
      ? readFileSync(join(home, 'calls'), 'utf8')
      : '';
  return { home, cwd, env, command, run, git, commit, file, calls };
}

test('dry run previews the frozen installation without writes and refuses another origin', t => {
  const f = fixture(t);
  const preview = f.run('--dry-run');
  assert.equal(preview.exitCode, 0);
  assert.match(JSON.stringify(preview), /install --frozen-lockfile/);
  assert.equal(existsSync(f.env.XDG_STATE_HOME), false);
  f.git('remote', 'set-url', 'origin', 'https://github.com/fork/groupi.git');
  assert.equal(f.run().exitCode, 2);
  assert.equal(f.calls(), '');
});

test('a frozen install resumes with verified local hooks and reinstalls for reviewed lock changes', t => {
  const f = fixture(t);
  const sibling = f.git('config', '--get', 'core.hooksPath');
  f.file('notes', 'preserve');
  f.file('.env', 'credential');
  const initial = f.run();
  assert.equal(initial.exitCode, 0, JSON.stringify(initial));
  assert.equal(
    f.calls(),
    'install --frozen-lockfile\ncheck:workspace-source\n'
  );
  assert.equal(f.run().exitCode, 0);
  assert.equal(f.calls().match(/install/g).length, 1);
  f.file('pnpm-lock.yaml', 'importers:\n  .: {}\n');
  assert.equal(f.run().exitCode, 2);
  f.git('add', 'pnpm-lock.yaml');
  f.git(
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.com',
    '-c',
    'core.hooksPath=/dev/null',
    'commit',
    '-qm',
    'lock'
  );
  assert.equal(f.run().exitCode, 0);
  assert.equal(f.calls().match(/install/g).length, 2);
  assert.equal(f.git('config', '--get', 'core.hooksPath'), sibling);
  assert.equal(readFileSync(join(f.cwd, 'notes'), 'utf8'), 'preserve');
  assert.equal(readFileSync(join(f.cwd, '.env'), 'utf8'), 'credential');
  assert.equal(f.git('diff', '--name-only'), '');
});

test('registry failure stays pending even when install metadata appeared', t => {
  const f = fixture(t);
  f.file('../offline');
  const failed = f.run();
  assert.equal(failed.exitCode, 1);
  assert.doesNotMatch(JSON.stringify(failed), /secret/);
  assert.ok(failed.pending.includes('dependencies'));
  rmSync(join(f.home, 'offline'));
  assert.equal(f.run().exitCode, 0);
  assert.equal(f.calls().match(/install/g).length, 2);
  assert.equal(f.git('branch', '--show-current'), 'task');
});

test('competing starts report the active run without starting a second installer', async t => {
  const f = fixture(t);
  f.file('../slow');
  const proc = spawn(process.execPath, f.command(), { cwd: f.cwd, env: f.env });
  const done = once(proc, 'close');
  let output = '';
  proc.stdout.on('data', chunk => (output += chunk));
  for (let n = 0; n < 100 && !f.calls(); n++)
    await new Promise(resolve => setTimeout(resolve, 50));
  const second = f.run();
  await done;
  assert.equal(second.exitCode, 2);
  assert.equal(second.activeRunId, JSON.parse(output).runId);
  assert.equal(f.calls().match(/install/g).length, 1);
});

test('targeted repairs never overwrite custom hooks or run unrelated steps', t => {
  const f = fixture(t);
  assert.equal(f.run('repair', '--only', 'dependencies').exitCode, 0);
  assert.equal(existsSync(join(f.cwd, '.husky/_')), false);
  const calls = f.calls();
  assert.equal(f.run('repair', '--only', 'hooks').exitCode, 0);
  assert.equal(f.git('status', '--porcelain'), '');
  f.file('.husky/_/pre-push', 'custom');
  assert.equal(f.run('repair', '--only', 'hooks').exitCode, 2);
  assert.equal(
    readFileSync(join(f.cwd, '.husky/_/pre-push'), 'utf8'),
    'custom'
  );
  assert.equal(f.calls(), calls);
});

test('custom paths, lifecycle changes, replaced dependency trees and unreviewed inputs stop before pnpm', t => {
  const f = fixture(t);
  f.git('config', 'core.hooksPath', 'custom');
  assert.equal(f.run().exitCode, 2);
  f.git('config', 'core.hooksPath', '.husky/_');
  f.file('../sibling/marker', 'preserve');
  symlinkSync(join(f.home, 'sibling'), join(f.cwd, 'node_modules'));
  assert.equal(f.run().exitCode, 2);
  rmSync(join(f.cwd, 'node_modules'));
  rmSync(join(f.cwd, 'packages/shared/package.json'));
  assert.equal(f.run().exitCode, 2);
  f.file(
    'packages/shared/package.json',
    '{"scripts":{"postinstall":"unreviewed"}}'
  );
  f.commit();
  assert.equal(f.run().exitCode, 2);
  assert.equal(f.calls(), '');
});

test('hook repair rejects a modified installer helper', t => {
  const f = fixture(t);
  assert.equal(f.run('repair', '--only', 'dependencies').exitCode, 0);
  f.file('node_modules/husky/husky', 'unreviewed');
  assert.equal(f.run('repair', '--only', 'hooks').exitCode, 2);
  assert.equal(existsSync(join(f.cwd, '.husky/_/h')), false);
});

function kickoff(f, client, ...args) {
  const result = spawnSync(
    process.execPath,
    [
      join(import.meta.dirname, 'kickoff.mjs'),
      '--client',
      client,
      '--checkout',
      f.cwd,
      '--branch',
      'task',
      '--common-dir',
      join(f.cwd, '.git'),
      '--json',
      ...args,
    ],
    { cwd: f.home, env: f.env, encoding: 'utf8' }
  );
  assert.equal(result.stderr, '');
  const report = JSON.parse(result.stdout);
  assert.equal(result.status, report.exitCode);
  return report;
}

test('creation clients show pending setup for the selected native checkout without installing', t => {
  const f = fixture(t);
  for (const client of ['codex', 'cursor', 'workmux', 't3', 'git']) {
    const report = kickoff(f, client);
    assert.equal(report.identity.checkout, f.cwd);
    assert.equal(report.exitCode, 2);
    assert.match(
      report.checks.find(c => c.id === 'initialization').reason,
      /--initialize/
    );
  }
  assert.equal(f.calls(), '');
  assert.equal(existsSync(f.env.XDG_STATE_HOME), false);
});

test('authorized kickoff initializes once and reopen checks readiness without repeating setup', t => {
  const f = fixture(t);
  const report = kickoff(
    f,
    't3',
    '--initialize',
    '--trusted-head',
    f.git('rev-parse', 'HEAD')
  );
  assert.equal(report.exitCode, 0, JSON.stringify(report));
  assert.equal(report.setup.stage, 'setup');
  assert.equal(
    f.calls(),
    'install --frozen-lockfile\ncheck:workspace-source\n'
  );
  const reopened = kickoff(f, 'cursor');
  assert.equal(reopened.exitCode, 0, JSON.stringify(reopened));
  assert.equal(
    f.calls(),
    'install --frozen-lockfile\ncheck:workspace-source\n'
  );
});

test('review kickoff stays read-only even with an initialization request or mismatched target', t => {
  const f = fixture(t);
  const args = ['--initialize', '--trusted-head', f.git('rev-parse', 'HEAD')];
  assert.equal(
    kickoff(f, 'git', '--review').checks.find(c => c.id === 'initialization')
      .status,
    'not-applicable'
  );
  assert.equal(kickoff(f, 'git', '--review', ...args).exitCode, 2);
  assert.equal(
    kickoff(f, 'git', '--initialize', '--trusted-head', '0'.repeat(40))
      .exitCode,
    2
  );
  f.git('branch', '-m', 'other');
  assert.equal(kickoff(f, 'git', ...args).exitCode, 2);
  assert.equal(f.calls(), '');
});

test('Cursor bootstrap announces pending initialization without running checkout code', () => {
  const config = JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../.cursor/worktrees.json'),
      'utf8'
    )
  );
  assert.deepEqual(config['setup-worktree'], [
    'echo "Groupi setup pending. Run trusted kickoff, then --initialize after review. See docs/agents/worktrees.md"',
  ]);
});

test('sibling checkout dependency versions stay isolated through a failed kickoff and retry', t => {
  const first = fixture(t);
  const second = fixture(t);
  second.env.XDG_STATE_HOME = first.env.XDG_STATE_HOME;
  function initialize(f, client, version) {
    f.file(
      'pnpm-lock.yaml',
      'importers:\n  .:\n    dependencies:\n      example: ' + version + '\n'
    );
    f.commit();
    return kickoff(
      f,
      client,
      '--initialize',
      '--trusted-head',
      f.git('rev-parse', 'HEAD')
    );
  }
  assert.equal(initialize(first, 'codex', '1.0.0').exitCode, 0);
  assert.equal(second.calls(), '');
  second.file('../offline');
  const failure = initialize(second, 'workmux', '2.0.0');
  assert.equal(failure.exitCode, 1);
  assert.match(
    failure.checks.find(c => c.id === 'initialization').reason,
    /pending/i
  );
  rmSync(join(second.home, 'offline'));
  assert.equal(
    kickoff(
      second,
      'workmux',
      '--initialize',
      '--trusted-head',
      second.git('rev-parse', 'HEAD')
    ).exitCode,
    0
  );
  assert.match(
    readFileSync(join(first.cwd, 'node_modules/.pnpm/lock.yaml'), 'utf8'),
    /example: 1\.0\.0/
  );
  assert.match(
    readFileSync(join(second.cwd, 'node_modules/.pnpm/lock.yaml'), 'utf8'),
    /example: 2\.0\.0/
  );
  assert.equal(
    first.calls(),
    'install --frozen-lockfile\ncheck:workspace-source\n'
  );
});
