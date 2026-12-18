import process from 'node:process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const cli = fileURLToPath(new URL('./impact.mjs', import.meta.url));
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'impact-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', ...args],
      { cwd, env, encoding: 'utf8' }
    ).trim();
  function write(file, data = 'source') {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), data);
  }
  function commit() {
    git('add', '.');
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  }
  git('init', '-qb', 'feature');
  for (const pkg of [
    'web',
    'mobile',
    'shared',
    'sdk',
    'cli',
    'portal',
    'convex',
  ])
    write(
      (pkg === 'convex' ? 'convex' : 'packages/' + pkg) + '/package.json',
      JSON.stringify({
        name: '@groupi/' + pkg,
        dependencies:
          pkg === 'portal' ? { '@groupi/mobile': 'workspace:*' } : {},
      })
    );
  write('packages/web/card.tsx');
  write('packages/web/card.test.ts');
  const base = commit();
  git('branch', 'test');
  function check(args = [], extra = {}, command = cli) {
    const { stdout, stderr, status } = spawnSync(
      process.execPath,
      [command, '--json', ...args],
      { cwd, env: { ...env, ...extra }, encoding: 'utf8' }
    );
    assert.ok(stdout, stderr);
    const report = JSON.parse(stdout);
    assert.equal(status, report.exitCode);
    return report;
  }
  return { git, write, commit, base, check };
}

test('isolated web UI covers browser history and explains exclusions', t => {
  const { write, check, base } = fixture(t);
  write('packages/web/card.tsx', 'updated');
  const plan = check();
  assert.equal(plan.schemaVersion, 1);
  assert.equal(plan.comparison.base, base);
  assert.equal(plan.risk, 'low');
  assert.equal(plan.exitCode, 0);
  assert.equal(plan.needsTokenLint, true);
  assert.ok(plan.selected.includes('test-web'));
  assert.ok(plan.selected.includes('test-history'));
  assert.ok(plan.excluded.includes('test-mobile'));
  assert.equal(plan.checks.length, 9);
  assert.ok(plan.checks.every(c => c.reason));
});

test('unions committed, staged, unstaged and new inputs while preserving kickoff edits', t => {
  const { git, write, commit, check } = fixture(t);
  write('packages/web/banner.ts');
  commit();
  git('mv', 'packages/web/card.tsx', 'packages/mobile/card.tsx');
  git('add', '.');
  git('rm', 'packages/web/card.test.ts');
  write('packages/mobile/card.tsx', 'new content');
  write('packages/web/banner.ts', 'unstaged');
  const path = 'packages/sdk/new \ninput.ts';
  write(path);
  const before = git('status', '--porcelain');
  const plan = check(['--kickoff', path]);
  assert.deepEqual(plan.paths, [
    'packages/mobile/card.tsx',
    path,
    'packages/web/banner.ts',
    'packages/web/card.test.ts',
    'packages/web/card.tsx',
  ]);
  assert.deepEqual(plan.eligiblePaths, [
    'packages/mobile/card.tsx',
    path,
    'packages/web/banner.ts',
  ]);
  assert.deepEqual(plan.preExisting, [path]);
  assert.ok(plan.selected.includes('test-portal'));
  assert.equal(git('status', '--porcelain'), before);
});

test('shared behavior reaches both clients and backend contract consumers even without manifest edges', t => {
  const { write, check } = fixture(t);
  write('packages/shared/src/time.ts');
  const plan = check();
  assert.equal(plan.risk, 'medium');
  assert.equal(plan.unresolved, false);
  assert.equal(plan.selected.length, 9);
});

for (const fault of ['base', 'graph', 'unknown']) {
  test(
    fault + ' uncertainty selects all groups and blocks narrow verification',
    t => {
      const { git, write, check } = fixture(t);
      if (fault === 'base') git('branch', '-d', 'test');
      if (fault === 'graph') write('packages/mobile/package.json', 'invalid');
      if (fault === 'unknown') write('new-tool/file.ts');
      write('packages/web/edit.ts');
      const plan = check();
      assert.equal(plan.exitCode, 2);
      assert.equal(plan.unresolved, true);
      assert.equal(plan.selected.length, 9);
      assert.equal(plan.excluded.length, 0);
      assert.ok(plan.paths.includes('packages/web/edit.ts'));
      assert.match(
        plan.checks.find(c => c.status === 'blocked').reason,
        new RegExp(fault, 'i')
      );
    }
  );
}

for (const [path, risk] of [
  ['packages/web/canEditPermissions.ts', 'high'],
  ['convex/schema.ts', 'high'],
  ['pnpm-lock.yaml', 'high'],
  ['t3.json', 'high'],
  ['.cursor/worktrees.json', 'high'],
  ['convex/migrations/drop.ts', 'critical'],
  ['docs/intro.md', 'minimal'],
]) {
  test(path + ' risk and coverage', t => {
    const { write, check } = fixture(t);
    write(path);
    const plan = check();
    assert.equal(plan.risk, risk);
    assert.equal(plan.unresolved, false);
    assert.equal(plan.selected.length, 9);
    assert.equal(plan.needsGeneration, path.startsWith('convex/'));
  });
}

test('PR comparison uses exact Git revisions and ignores unrelated runner files, pushes stay broad', t => {
  const { git, write, commit, base, check } = fixture(t);
  const repository = { full_name: 'groupi-app/groupi' };
  git(
    'config',
    'remote.origin.url',
    'https://github.com/groupi-app/groupi.git'
  );
  write('packages/web/page.tsx');
  const sha = commit();
  write('packages/mobile/package.json', 'malformed');
  write(
    'event.json',
    JSON.stringify({
      number: 42,
      repository,
      pull_request: {
        number: 42,
        base: { repo: repository, ref: 'test', sha: base },
        head: { repo: repository, ref: 'feature', sha },
      },
    })
  );
  const plan = check([], {
    GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_EVENT_PATH: 'event.json',
    GITHUB_ACTIONS: 'true',
    GITHUB_REPOSITORY: repository.full_name,
    GITHUB_REF: 'refs/pull/42/merge',
    GITHUB_SHA: sha,
  });
  assert.deepEqual(plan.paths, ['packages/web/page.tsx']);
  assert.equal(plan.comparison.freshness, 'event-snapshot');
  assert.ok(plan.excluded.includes('test-mobile'));
  assert.equal(
    check(['--head', sha], { GITHUB_EVENT_NAME: 'push' }).selected.length,
    9
  );
});

test('policy changes force full coverage even when unstaged content cancels the index', t => {
  const { git, write, check } = fixture(t);
  write('.agents/rules/command-policy.json', '{}');
  write('packages/web/card.tsx', 'staged');
  git('add', '.');
  write('packages/web/card.tsx');
  const plan = check();
  assert.equal(plan.unresolved, false);
  assert.equal(plan.selected.length, 9);
  assert.ok(plan.paths.includes('packages/web/card.tsx'));
});

test('trusted CI selection handles a merge with deleted navigation, SDK edits and untrusted policy input', t => {
  const { git, write, commit, base, check } = fixture(t);
  const repository = { full_name: 'groupi-app/groupi' };
  git(
    'config',
    'remote.origin.url',
    'https://github.com/groupi-app/groupi.git'
  );
  git('rm', 'packages/web/card.tsx');
  write('packages/sdk/new.ts');
  const head = commit();
  git('checkout', '-q', 'test');
  git('merge', '--no-ff', '-qm', 'merge', head);
  const tested = git('rev-parse', 'HEAD');
  write('scripts/workflow/impact.mjs', 'throw Error("untrusted")');
  function select(baseSha, mergeSha = tested) {
    write(
      'event.json',
      JSON.stringify({
        number: 42,
        repository,
        pull_request: {
          number: 42,
          merge_commit_sha: mergeSha,
          base: { repo: repository, ref: 'test', sha: baseSha },
          head: { repo: repository, ref: 'feature', sha: head },
        },
      })
    );
    return check(
      ['plan'],
      {
        BASE: baseSha,
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_EVENT_PATH: 'event.json',
        GITHUB_ACTIONS: 'true',
        GITHUB_REPOSITORY: repository.full_name,
        GITHUB_REF: 'refs/pull/42/merge',
        GITHUB_SHA: tested,
      },
      fileURLToPath(new URL('./ci-shadow.mjs', import.meta.url))
    ).plan;
  }
  const plan = select(base);
  assert.equal(plan.tested, tested);
  assert.deepEqual(
    plan.decisions
      .filter(c => c.status === 'ready')
      .map(c => c.id)
      .sort(),
    [
      'quality-checks',
      'test-builds',
      'test-history',
      'test-portal',
      'test-sdks',
      'test-web',
    ]
  );
  assert.deepEqual(select(base, null), plan);
  assert.deepEqual(select(base, 'b'.repeat(40)), plan);
  assert.ok(
    select('a'.repeat(40), null).decisions.every(c => c.status === 'ready')
  );
  assert.ok(select('a'.repeat(40)).decisions.every(c => c.status === 'ready'));
});

function rehearseDocs(t, edit) {
  const { git, write, commit, check } = fixture(t);
  const repo = { full_name: 'groupi-app/groupi' };
  git(
    'config',
    'remote.origin.url',
    'https://github.com/groupi-app/groupi.git'
  );
  const guide = 'docs/group-polls.md';
  write(guide, '# Polls\n');
  const base = commit();
  edit({ guide, write, git });
  const head = commit();
  git('checkout', '-q', '--detach', base);
  git('merge', '--no-ff', '-qm', 'merge', head);
  const tested = git('rev-parse', 'HEAD');
  write(
    'event.json',
    JSON.stringify({
      number: 42,
      repository: repo,
      pull_request: {
        number: 42,
        merge_commit_sha: tested,
        base: { repo, ref: 'test', sha: base },
        head: { repo, ref: 'feature', sha: head },
      },
    })
  );
  write(guide, '# Uncommitted\n');
  return check(
    [],
    {
      BASE: base,
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_ACTIONS: 'true',
      GITHUB_REPOSITORY: repo.full_name,
      GITHUB_REF: 'refs/pull/42/merge',
      GITHUB_SHA: tested,
      GITHUB_EVENT_PATH: 'event.json',
    },
    fileURLToPath(new URL('./ci-docs.mjs', import.meta.url))
  );
}

test('reviewed prose is only a rehearsal candidate with full verification required', t => {
  const report = rehearseDocs(t, ({ write, guide }) =>
    write(guide, '# New polls\n\nMembers vote.\n')
  );
  assert.equal(report.candidate, true);
  assert.equal(report.fullVerificationRequired, true);
  assert.equal(report.exitCode, 0);
});

test('portal inputs, configuration, deletions and executable modes retain full coverage', async t => {
  for (const [name, edit] of Object.entries({
    portal: ({ write }) =>
      write('docs/adr/0007-optional-convex-sdk-subscriptions.md', '# SDK\n'),
    mixed: ({ write, guide }) => {
      write(guide, '# Poll\n');
      write('turbo.json', '{}');
    },
    deletion: ({ git, guide }) => git('rm', guide),
    executable: ({ git, guide }) => {
      git('config', 'core.fileMode', 'false');
      git('update-index', '--chmod=+x', guide);
    },
  }))
    await t.test(name, t => {
      const report = rehearseDocs(t, edit);
      assert.equal(report.candidate, false);
      assert.equal(report.checks[0].status, 'not-applicable');
    });
});

test('integrity rejects malformed prose and unsupported Markdown even with a clean working copy', async t => {
  for (const [name, body] of Object.entries({
    conflict: '# Polls\n<<<<<<< HEAD\n',
    missingTitle: 'Untitled\n',
    code: '# Polls\n~~~sh\nexit\n~~~\n',
    html: '# Polls\n<script>alert()</script>\n',
    link: '# Polls\n[missing](bad.md)\n',
  }))
    await t.test(name, t => {
      const report = rehearseDocs(t, ({ write, guide }) => write(guide, body));
      assert.equal(report.candidate, false);
      assert.equal(report.exitCode, 1);
    });
});

test('missing runner evidence blocks a documentation rehearsal', t => {
  const { check } = fixture(t);
  const report = check(
    [],
    {},
    fileURLToPath(new URL('./ci-docs.mjs', import.meta.url))
  );
  assert.equal(report.exitCode, 2);
  assert.equal(report.candidate, false);
  assert.equal(report.fullVerificationRequired, true);
});

test('other Cursor configuration remains unresolved', t => {
  const { write, check } = fixture(t);
  write('.cursor/other.json');
  const plan = check();
  assert.equal(plan.exitCode, 2);
  assert.equal(plan.unresolved, true);
  assert.equal(plan.selected.length, 9);
});
