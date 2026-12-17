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
      'if [ "$*" = "$FAIL" ]; then echo "AssertionError: expected syntheticSecret to deeply equal hiddenSecret" >&2; exit 1; fi\n',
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
    assert.doesNotMatch(r.stdout, /syntheticSecret|hiddenSecret/);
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
  assert.equal(failed.attempts[0].diagnostic, 'Deep equality mismatch');
  assert.match(failed.reason, /Deep equality mismatch/);
  assert.equal(failed.reproduce, 'pnpm test:web');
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

test('PR kickoff lists relevant acceptance scenarios without running suites', t => {
  const { file, run } = fixture(t);
  file('packages/web/view.tsx');
  const r = run('pr', '--kickoff');
  assert.equal(r.stage, 'kickoff');
  for (const scenario of [
    'success',
    'failure',
    'permissions',
    'signed-in',
    'accessibility',
  ])
    assert.ok(r.scenarios.includes(scenario));
  assert.ok(!r.scenarios.includes('native'));
});

test('offline PR inspection preserves local verification and discloses draft blockers without rerunning checks', t => {
  const { file, git, run, commands } = fixture(t);
  file('docs/a.md', 'doc');
  git('add', '.');
  git('commit', '-qm', 'doc');
  const local = run('standard');
  const before = commands();
  const r = run('pr', '--inspect', '--issue', '545');
  assert.equal(r.standard, local.runId);
  assert.equal(r.progress.locallyVerified, true);
  assert.equal(r.progress.draftReady, true);
  assert.equal(r.progress.mergeReady, false);
  assert.match(r.draft, /#545/);
  assert.match(r.draft, /github/);
  assert.deepEqual(commands(), before);
  file('docs/a.md', 'changed');
  assert.equal(run('pr', '--inspect').progress.locallyVerified, false);
});

test('online refresh binds GitHub status to exact revisions and fails closed on unknown mergeability', t => {
  const { file, git, run, env } = fixture(t);
  file('docs/a.md', 'doc');
  git('add', '.');
  git('commit', '-qm', 'doc');
  file('../bin/gh', '#!/bin/sh\necho "$RESULT"\n', 0o755);
  const remote = {
    number: 123,
    headRefName: 'feature',
    headRefOid: git('rev-parse', 'HEAD'),
    baseRefName: 'test',
    baseRefOid: git('rev-parse', 'test'),
    isCrossRepository: false,
    mergeable: 'MERGEABLE',
    state: 'OPEN',
    mergeStateStatus: 'CLEAN',
    reviewDecision: 'APPROVED',
    isDraft: false,
    statusCheckRollup: [{ state: 'SUCCESS' }],
  };
  const inspect = overrides => {
    env.RESULT = JSON.stringify({ ...remote, ...overrides });
    return run('pr', '--inspect', '--online', '--pr', '123');
  };
  assert.equal(run('pr').progress.locallyVerified, true);
  assert.ok(
    inspect({ headRefOid: 'f'.repeat(40) }).openGates.includes('github')
  );
  assert.ok(
    inspect({ mergeable: 'UNKNOWN' }).openGates.includes('mergeability')
  );
  assert.equal(inspect({}).progress.mergeReady, true);
  assert.equal(inspect({ state: 'CLOSED' }).progress.merged, false);
});

test('a public preview never proves isolated sign-in, matching backend or native availability', t => {
  const { file, git, run } = fixture(t);
  file('packages/web/example.tsx', 'web');
  file('packages/mobile/example.tsx', 'mobile');
  git('add', '.');
  git('commit', '-qm', 'ui');
  const r = run('pr');
  assert.equal(r.progress.draftReady, true);
  for (const id of [
    'signed-in',
    'backend',
    'native',
    'accessibility',
    'preview',
  ])
    assert.ok(r.openGates.includes(id), id);
  assert.equal(r.progress.accepted, false);
});

test('live observations require same checkout, same backend and current isolated run', t => {
  const { file, git, env, run } = fixture(t);
  file('packages/web/migrate.tsx', 'web');
  git('add', '.');
  git('commit', '-qm', 'web');
  file('../bin/gh', '#!/bin/sh\nexit 1\n', 0o755);
  const local = run('standard');
  const cwd = git('rev-parse', '--show-toplevel');
  assert.equal(local.exitCode, 0);
  const code = `
 import {runVerification} from '${import.meta.resolve('./verify.mjs')}';
 const inspect=patch=>runVerification(['pr','--inspect','--online','--pr','123'],
 challenge=>({...challenge,executionApproved:true,backendRevision:challenge.head,frontendRevision:challenge.head,previewExercised:true,schemaCompatible:true,isolated:true,authorizedIdentity:true,authorizedMutations:true,capturedDelivery:true,cleanupVerified:true,authenticatedNavigation:true,...patch})).openGates;
 console.log(JSON.stringify([inspect({}),inspect({backendRevision:'a'.repeat(40)}),inspect({cleanupVerified:false}),inspect({checkout:'/other'}),inspect({nonce:'old'})]));
 `;
  const [fresh, mismatch, publicOnly, other, stale] = JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd,
      env,
    })
  );
  assert.ok(!fresh.includes('execution-approval'));
  assert.ok(stale.includes('execution-approval'));
  assert.ok(!fresh.includes('signed-in'));
  assert.ok(mismatch.includes('backend'));
  assert.ok(!publicOnly.includes('preview'));
  for (const gates of [mismatch, publicOnly, other, stale])
    assert.ok(gates.includes('signed-in'));
});

test('inspection rejects a record with transplanted identity or missing executable proof', t => {
  const { file, run } = fixture(t);
  const local = run('standard');
  const path =
    '../state/groupi/tasks/' +
    local.taskId +
    '/verification/' +
    local.runId +
    '.json';
  for (const tampered of [
    { identity: { ...local.identity, checkout: '/other' } },
    {
      checks: local.checks.map(c =>
        c.id === 'check' ? { ...c, attempts: [] } : c
      ),
    },
  ]) {
    file(path, JSON.stringify({ ...local, ...tampered }));
    assert.ok(!run('pr', '--inspect').progress?.locallyVerified);
  }
});

test('a changed package-local Vitest target invalidates prior evidence', t => {
  const { run, file, git } = fixture(t);
  file('packages/web/view.ts', 'x');
  file('packages/web/node_modules/vitest/vitest.mjs', 'first');
  file('packages/web/node_modules/.bin/dummy');
  symlinkSync(
    '../vitest/vitest.mjs',
    join(
      git('rev-parse', '--show-toplevel'),
      'packages/web/node_modules/.bin/vitest'
    )
  );
  assert.equal(run('standard').exitCode, 0);
  file('packages/web/node_modules/vitest/vitest.mjs', 'second');
  assert.ok(run('results').openGates.includes('stale'));
  assert.equal(run('standard').reusedFrom, undefined);
});

test('generation uncertainty leaves independent checks runnable and test edits need no generation', t => {
  const { run, file, commands } = fixture(t);
  file('convex/example.test.ts', 'test');
  assert.equal(run('standard', '--suite', 'convex').exitCode, 0);
  file('convex/schema.ts', 'changed');
  assert.ok(
    run('standard', '--suite', 'shared').openGates.includes('generation')
  );
  assert.ok(commands().includes('test:shared'));
});

test('only a current trusted generation observation permits a changed signature', t => {
  const { file, git, env } = fixture(t);
  file('convex/function.ts', 'new signature');
  const code = `
 import {runVerification} from '${import.meta.resolve('./verify.mjs')}';
 const run=observe=>runVerification(['standard','--suite','convex'],undefined,observe);
 let receipt;
 const fresh=run(challenge=>receipt={...challenge,generated:true});
 const replay=run(()=>receipt);
 console.log(JSON.stringify([fresh.exitCode,replay.openGates]));
 `;
  const [exit, gates] = JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: git('rev-parse', '--show-toplevel'),
      env,
    })
  );
  assert.equal(exit, 0);
  assert.ok(gates.includes('generation'));
});
