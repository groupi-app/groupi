import process from 'node:process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  realpathSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const cli = fileURLToPath(new URL('./changeset-check.mjs', import.meta.url));
const note = "---\n'@groupi/web': patch\n---\nFix calendar editing.";
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'changeset-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {
    PATH: process.env.PATH,
    HOME: realpathSync(cwd),
    XDG_STATE_HOME: join(realpathSync(cwd), '.git', 'state'),
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', ...args],
      { cwd, env, encoding: 'utf8' }
    ).trim();
  function write(file, data) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), data);
  }
  function commit() {
    git('add', '.');
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  }
  git('init', '-qb', 'feature');
  for (const pkg of ['web', 'shared'])
    write(
      'packages/' + pkg + '/package.json',
      JSON.stringify({ name: '@groupi/' + pkg })
    );
  write('.changeset/old.md', note);
  const base = commit();
  git('branch', 'test');
  function check(args = [], input = '', overrides = {}) {
    const { stdout, stderr, status } = spawnSync(
      process.execPath,
      [cli, '--json', ...args],
      { cwd, env: { ...env, ...overrides }, input, encoding: 'utf8' }
    );
    assert.ok(stdout, stderr);
    const report = JSON.parse(stdout);
    assert.equal(status, report.exitCode);
    return report;
  }
  return { git, write, commit, base, check };
}
function runner(git, write, pr) {
  const repository = { full_name: 'groupi-app/groupi' };
  git(
    'config',
    'remote.origin.url',
    'https://github.com/groupi-app/groupi.git'
  );
  write(
    '.git/pr.json',
    JSON.stringify({
      number: 42,
      repository,
      pull_request: {
        ...pr,
        number: 42,
        base: { repo: repository, ...pr.base },
        head: { ref: 'feature', repo: repository, ...pr.head },
      },
    })
  );
  return {
    GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_ACTIONS: 'true',
    GITHUB_REPOSITORY: repository.full_name,
    GITHUB_SHA: pr.merge_commit_sha ?? pr.head.sha,
    GITHUB_REF: 'refs/pull/42/merge',
    GITHUB_EVENT_PATH: git('rev-parse', '--absolute-git-dir') + '/pr.json',
  };
}
test('offline preview compares the working tree to test, never main by accident', t => {
  const { git, write, base, check } = fixture(t);
  write('docs/topic.md', 'hello');
  const report = check();
  assert.equal(report.exitCode, 0);
  assert.equal(report.comparisons[0].mergeBase, base);
  assert.equal(report.comparisons[0].freshness, 'local');
  git('branch', 'main');
  git('branch', '-d', 'test');
  assert.equal(check().exitCode, 2);
  assert.equal(check(['--target', 'main']).exitCode, 0);
  assert.equal(check(['--target', 'main', '--final']).exitCode, 2);
});
test('verified PR uses exact fork revisions, rejects contradictions and shallow ancestry', t => {
  const { git, write, base, commit, check } = fixture(t);
  write('docs/readme.md', 'hello');
  const head = commit();
  write('packages/web/index.ts', 'uncommitted');
  let event;
  const pr = {
    base: { ref: 'main', sha: base, repo: { full_name: 'groupi-app/groupi' } },
    head: { ref: 'test', sha: head, repo: { full_name: 'fork/groupi' } },
  };
  const setPR = () => (event = runner(git, write, pr));
  setPR();
  const result = check(['--final'], '', event);
  assert.equal(result.exitCode, 0);
  assert.equal(result.comparisons[0].workingTree, false);
  assert.equal(result.comparisons[0].promotion, false);
  assert.equal(check(['--target', 'test'], '', event).exitCode, 2);
  pr.head.repo = pr.base.repo;
  setPR();
  assert.equal(check([], '', event).comparisons[0].promotion, true);
  write('.git/shallow', base + '\n');
  assert.equal(check([], '', event).exitCode, 2);
});
test('mixed feature needs a new meaningful release note for every affected package', t => {
  const { git, write, check } = fixture(t);
  write('packages/web/app.ts', 'feature');
  write('docs/topic.md', 'docs');
  git('mv', '.changeset/old.md', '.changeset/renamed.md');
  assert.equal(check().exitCode, 1);
  const add = data => write('.changeset/new.md', data);
  for (const invalid of [
    note.replace('patch', 'urgent'),
    note.replace('web', 'bogus'),
    note.replace('web', 'shared'),
    note.replace('Fix calendar editing.', 'TODO'),
    '---\n---\nUpdate',
  ]) {
    add(invalid);
    assert.equal(check().exitCode, 1);
  }
  add(note.replace('calendar', 'date'));
  const result = check();
  assert.equal(result.exitCode, 0);
  assert.equal(result.comparisons[0].mixed, true);
  write('packages/shared/index.ts', 'additional change');
  assert.equal(check().exitCode, 1);
  add(
    note
      .replace('calendar', 'date')
      .replace('patch', "patch\n'@groupi/shared': minor")
  );
  assert.equal(check().exitCode, 0);
});
test('push previews independently evaluate each supplied commit and skip branch deletion', t => {
  const { base, commit, write, check } = fixture(t);
  write('packages/web/file.ts', 'feature');
  const bare = commit();
  write('.changeset/new.md', note.replace('calendar', 'event'));
  const zero = '0'.repeat(40);
  const tuple = (name, sha) =>
    'refs/heads/' +
    name +
    ' ' +
    sha +
    ' refs/heads/' +
    name +
    ' ' +
    base +
    '\n';
  assert.equal(check(['--pre-push'], tuple('bare', bare)).exitCode, 1);
  const covered = commit();
  const result = check(
    ['--pre-push'],
    tuple('bare', bare) + tuple('covered', covered) + tuple('deleted', zero)
  );
  assert.equal(result.exitCode, 1);
  assert.deepEqual(
    result.comparisons.map(c => c.missing),
    [['@groupi/web'], []]
  );
  assert.equal(check(['--pre-push'], 'bad tuple').exitCode, 2);
});

test('unstaged renames and copies from the destination cannot cover a hotfix', t => {
  const { git, write, check, commit } = fixture(t);
  git('switch', '-qc', 'main');
  write('.changeset/another.md', note.replace('calendar', 'location'));
  commit();
  git('switch', '-q', 'feature');
  write('packages/web/hotfix.ts', 'fix');
  git('rm', '.changeset/old.md');
  write('.changeset/copy.md', note);
  const preview = () => check(['--target', 'main']);
  assert.equal(preview().exitCode, 1);
  write('.changeset/copy.md', note.replace('calendar', 'location'));
  assert.equal(preview().exitCode, 1);
  write(
    '.changeset/copy.md',
    note.replace('calendar', 'time').replaceAll("'", '')
  );
  assert.equal(preview().exitCode, 1);
  write('.changeset/copy.md', note.replace('calendar', 'time'));
  assert.equal(preview().exitCode, 0);
});

test('promotion accepts accumulated notes and distinguishes scripts from unknown root changes', t => {
  const { git, write, commit, check } = fixture(t);
  git('switch', '-q', 'test');
  write('package.json', '{"scripts":{}}');
  commit();
  git('branch', 'main');
  write('packages/web/calendar.ts', 'fix');
  write('.changeset/release.md', note.replace('calendar', 'timezone'));
  write('package.json', '{"scripts":{"check":"node check.mjs"}}');
  commit();
  const promotion = () => check(['--target', 'main']);
  assert.equal(promotion().exitCode, 0);
  assert.equal(promotion().comparisons[0].promotion, true);
  write('package.json', '{"dependencies":{"new":"1.0.0"}}');
  assert.equal(promotion().exitCode, 2);
});

test('hook variables cannot redirect a comparison to a different checkout', t => {
  const { check, write } = fixture(t);
  const other = fixture(t);
  write('packages/web/edited.ts', 'feature');
  assert.equal(
    check([], '', {
      GIT_DIR: other.git('rev-parse', '--absolute-git-dir'),
      GIT_WORK_TREE: other.git('rev-parse', '--show-toplevel'),
    }).exitCode,
    1
  );
});

test('the same committed fixture produces the same decision locally, on push and in CI', t => {
  const { git, base, commit, write, check } = fixture(t);
  const compare = expected => {
    const head = commit();
    const event = runner(git, write, {
      base: { ref: 'test', sha: base },
      head: { sha: head },
    });
    for (const result of [
      check(),
      check(['--pre-push'], 'HEAD ' + head + ' refs/heads/feature ' + base),
      check(['--final'], '', event),
    ]) {
      assert.equal(result.exitCode, expected);
      assert.ok(result.comparisons[0].exemptionReason);
    }
  };
  write('docs/info.md', 'guide');
  compare(0);
  write('packages/web/calendar.ts', 'fix');
  write('.changeset/new.md', 'broken');
  compare(1);
  write('.changeset/new.md', note.replace('calendar', 'timezone'));
  compare(0);
});

test('batch review reuses only unchanged choices and cannot satisfy a push', t => {
  const { git, write, commit, base, check } = fixture(t);
  write('packages/web/calendar.ts', 'fix');
  write('packages/shared/time.ts', 'feature');
  const head = commit();
  const choices = [
    { summary: 'Fix calendar editing.', releases: { '@groupi/web': 'patch' } },
    {
      summary: 'Add weekly reminders.',
      releases: { '@groupi/shared': 'minor' },
    },
  ];
  const review = (...args) => {
    write('.git/batch.json', JSON.stringify(choices));
    return check(['--proposals', '.git/batch.json', ...args]);
  };
  const confirm = key => review('--record-confirmation', key);
  const first = review().batch;
  assert.deepEqual(first.pending, choices);
  assert.equal(confirm(first.digest).batch.pending.length, 0);
  assert.equal(review().batch.pending.length, 0);
  choices[1].releases['@groupi/shared'] = 'major';
  assert.ok(confirm(first.digest).openGates.includes('review'));
  assert.deepEqual(review().batch.pending, [choices[1]]);
  confirm(review().batch.digest);
  write('packages/web/calendar.ts', 'different fix');
  assert.deepEqual(review().batch.pending, [choices[0]]);
  assert.equal(git('ls-files', '--others', '.changeset'), '');
  assert.equal(
    check(['--pre-push'], 'HEAD ' + head + ' refs/heads/feature ' + base)
      .exitCode,
    1
  );
});
test('stop hook advises once per material change, including committed work', t => {
  const { git, write, commit } = fixture(t);
  const cwd = git('rev-parse', '--show-toplevel');
  const hook = fileURLToPath(
    new URL('../../.codex/hooks/changeset_reminder.py', import.meta.url)
  );
  const stop = () =>
    JSON.parse(
      execFileSync('python3', [hook], {
        cwd,
        input: JSON.stringify({ cwd }),
        env: {
          PATH: process.env.PATH,
          HOME: cwd,
          XDG_STATE_HOME: join(cwd, '.git', 'state'),
        },
      })
    );
  write('packages/web/calendar.ts', 'fix');
  commit();
  assert.match(stop().systemMessage, /changeset/);
  assert.deepEqual(stop(), {});
  write('docs/help.md', 'irrelevant');
  assert.deepEqual(stop(), {});
  write('packages/web/calendar.ts', 'new fix');
  assert.match(stop().systemMessage, /changeset/);
  write('.changeset/added.md', note.replace('calendar', 'day'));
  assert.deepEqual(stop(), {});
});

test('pre-push reports disagreement while retaining the old exit code', t => {
  const { git, base, write, commit } = fixture(t);
  git('branch', 'origin/main');
  write('packages/web/navigation.ts', 'feature');
  const head = commit();
  const cwd = git('rev-parse', '--show-toplevel');
  const path = fileURLToPath(new URL('../../.husky/pre-push', import.meta.url));
  const output = execFileSync('sh', ['-e', path], {
    cwd,
    env: { PATH: process.env.PATH, HOME: cwd },
    input: 'HEAD ' + head + ' refs/heads/feature ' + base,
    encoding: 'utf8',
  });
  assert.match(output, /discrepancy/);
  assert.match(output, /@groupi\/web/);
});
test('final rejects synthetic unbound events and mixed command modes', t => {
  const { base, check } = fixture(t);
  const input = JSON.stringify({
    pull_request: { base: { ref: 'test', sha: base }, head: { sha: base } },
  });
  assert.equal(
    check(['--final'], input, {
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: '/dev/stdin',
    }).exitCode,
    2
  );
  assert.equal(
    check(
      ['--final', '--pre-push'],
      '(delete) ' + '0'.repeat(40) + ' refs/heads/feature ' + base
    ).exitCode,
    2
  );
});
test('runner accepts exact merge parents and rejects a stale checkout', t => {
  const { git, base, write, commit, check } = fixture(t);
  write('docs/readme.md', 'note');
  const head = commit();
  const merge = git(
    'commit-tree',
    head + '^{tree}',
    '-p',
    base,
    '-p',
    head,
    '-m',
    'merge'
  );
  const event = runner(git, write, {
    base: { ref: 'test', sha: base },
    head: { sha: head },
    merge_commit_sha: merge,
  });
  git('checkout', '-q', merge);
  assert.equal(
    check(['--final'], '', event).comparisons[0].freshness,
    'event-snapshot'
  );
  function compare(mergeSha, tested = merge) {
    const metadata = runner(git, write, {
      base: { ref: 'test', sha: base },
      head: { sha: head },
      merge_commit_sha: mergeSha,
    });
    return check(['--final'], '', { ...metadata, GITHUB_SHA: tested });
  }
  for (const stale of [undefined, null, 'a'.repeat(40)]) {
    assert.equal(compare(stale).comparisons[0]?.head, head);
  }
  assert.equal(compare('malformed').exitCode, 2);
  assert.equal(compare(null, head).exitCode, 2);
  git('checkout', '-q', head);
  assert.equal(compare(null).exitCode, 2);
  for (const parents of [[head, base], [base], [base, head, merge]]) {
    const wrong = git(
      'commit-tree',
      head + '^{tree}',
      ...parents.flatMap(parent => ['-p', parent]),
      '-m',
      'wrong parents'
    );
    git('checkout', '-q', wrong);
    assert.equal(compare(null, wrong).exitCode, 2);
  }
  git('checkout', '-q', base);
  assert.equal(check(['--final'], '', event).exitCode, 2);
});

test('only same-repository release automation can consume existing notes in a version-only PR', t => {
  const { git, commit, write, check } = fixture(t);
  write(
    'packages/web/package.json',
    JSON.stringify({ name: '@groupi/web', version: '1.0.0' })
  );
  const base = commit();
  git('rm', '.changeset/old.md');
  write(
    'packages/web/package.json',
    JSON.stringify({ name: '@groupi/web', version: '1.0.1' })
  );
  let head = commit();
  const version = (login = 'github-actions[bot]') =>
    check(
      ['--final', '--enforce'],
      '',
      runner(git, write, {
        base: { ref: 'main', sha: base },
        head: { ref: 'changeset-release/main', sha: head },
        user: { login, type: 'Bot' },
      })
    );
  assert.equal(version().exitCode, 0);
  assert.match(version().comparisons[0].exemptionReason, /consumed/i);
  assert.equal(version('outsider').exitCode, 2);
  write('packages/web/calendar.ts', 'unrelated change');
  head = commit();
  assert.equal(version().exitCode, 1);
});

test('only the root T3 manifest gets a tooling exemption', t => {
  const { write, check } = fixture(t);
  write('t3.json', '{}');
  assert.equal(check().exitCode, 0);
  write('t3.other.json', '{}');
  assert.deepEqual(check().comparisons[0].unknown, ['t3.other.json']);
});

test('only the Cursor worktree configuration gets a tooling exemption', t => {
  const { write, check } = fixture(t);
  write('.cursor/worktrees.json', '{}');
  assert.equal(check().exitCode, 0);
  write('.cursor/other.json', '{}');
  const report = check();
  assert.equal(report.exitCode, 2);
  assert.deepEqual(report.comparisons[0].unknown, ['.cursor/other.json']);
});

test('read-only approvals match the complete reviewed batch and source', t => {
  const { write, check, commit } = fixture(t);
  write('packages/web/calendar.ts', 'fix');
  write(
    '.git/batch.json',
    JSON.stringify([
      {
        summary: 'Fix calendar editing.',
        releases: { '@groupi/web': 'patch' },
      },
    ])
  );
  const args = ['--proposals', '.git/batch.json'];
  check([...args, '--record-confirmation', check(args).batch.digest]);
  write(
    '.changeset/approved.md',
    '---\n"@groupi/web": patch\n---\nFix calendar editing.'
  );
  commit();
  const inspect = () => check(['--approvals']).comparisons[0].approval;
  assert.equal(inspect(), 'matched');
  write('packages/web/calendar.ts', 'other');
  assert.equal(inspect(), 'unverified');
  write('packages/web/calendar.ts', 'fix');
  assert.equal(inspect(), 'matched');
});

test('push enforcement uses committed evidence and rollback keeps notes and approval', t => {
  const { git, write, commit, base, check } = fixture(t);
  git('switch', '-qc', 'release-feature');
  git('branch', 'origin/main');
  write('packages/web/edit.ts', 'fix');
  const head = commit();
  write(
    '.git/batch.json',
    JSON.stringify([
      { summary: 'Fix date editing.', releases: { '@groupi/web': 'patch' } },
    ])
  );
  const args = ['--proposals', '.git/batch.json'];
  check([...args, '--record-confirmation', check(args).batch.digest]);
  write('.changeset/new.md', note.replace('calendar', 'date'));
  const cwd = git('rev-parse', '--show-toplevel');
  const hook = fileURLToPath(new URL('../../.husky/pre-push', import.meta.url));
  function push(sha, env = {}) {
    return spawnSync('sh', ['-e', hook], {
      cwd,
      env: { PATH: process.env.PATH, HOME: cwd, ...env },
      input: 'HEAD ' + sha + ' refs/heads/release-feature ' + base,
      encoding: 'utf8',
    });
  }
  git('config', 'groupi.changesetMode', 'enforce');
  assert.equal(push(head).status, 1);
  assert.equal(push(head, { SKIP_CHANGESET: '1' }).status, 1);
  const except = push(head, {
    SKIP_CHANGESET: '1',
    CHANGESET_REASON: 'Internal refactor',
  });
  assert.equal(except.status, 0);
  assert.match(except.stdout, /Internal refactor/);
  git('config', 'groupi.changesetMode', 'shadow');
  assert.equal(push(head).status, 0);
  assert.equal(check(['--approvals']).comparisons[0].approval, 'matched');
  git('config', 'groupi.changesetMode', 'enforce');
  assert.equal(push(commit()).status, 0);
});

test('CI exempts only explicitly authorized missing coverage at the labeled PR revision', t => {
  const { git, write, commit, base, check } = fixture(t);
  write('packages/web/hotfix.ts', 'fix');
  let head = commit();
  const run = (grant, labels = [{ name: 'skip-changeset' }]) =>
    check(['--final', '--enforce'], '', {
      ...runner(git, write, {
        base: { ref: 'main', sha: base },
        head: { ref: 'changeset-release/main', sha: head },
        labels,
      }),
      SKIP_CHANGESET: '1',
      CHANGESET_REASON: 'local',
      GROUPI_CHANGESET_EXEMPTION: JSON.stringify(grant),
    });
  const approved = {
    pr: 42,
    target: 'main',
    head,
    reason: 'Internal refactor',
  };
  assert.equal(run().exitCode, 1);
  assert.equal(run(approved, []).exitCode, 1);
  for (const invalid of [
    { reason: ' ' },
    { pr: 43 },
    { target: 'test' },
    { head: base },
  ])
    assert.equal(run({ ...approved, ...invalid }).exitCode, 1);
  const report = run(approved);
  assert.equal(report.exitCode, 0);
  assert.match(report.checks.at(-1).reason, /Internal refactor/);
  write('.changeset/new.md', 'invalid');
  head = commit();
  assert.equal(run({ ...approved, head }).exitCode, 1);
});

test('direct pushes follow each destination and agree with CI on release coverage', t => {
  const { git, write, commit, base, check } = fixture(t);
  git('branch', 'main');
  write('packages/web/hotfix.ts', 'fix');
  const head = commit();
  git('branch', '-f', 'test', head);
  const tuple = ref =>
    'HEAD ' + head + ' refs/heads/' + ref + ' ' + base + '\n';
  const push = () =>
    check(['--pre-push', '--enforce'], tuple('main') + tuple('develop'));
  assert.deepEqual(
    push().comparisons.map(row => row.target),
    ['main']
  );
  assert.ok(push().openGates.includes('push-1'));
  git('branch', 'develop', base);
  const result = push();
  assert.deepEqual(
    result.comparisons.map(row => row.target),
    ['main', 'develop']
  );
  for (const row of result.comparisons) {
    const event = runner(git, write, {
      base: { ref: row.target, sha: base },
      head: { sha: head },
    });
    const ci = check(['--final', '--enforce'], '', event);
    assert.equal(ci.exitCode, 1);
    assert.deepEqual(row.missing, ci.comparisons[0].missing);
  }
});

test('enforcement cannot silently drop or corrupt pending notes', t => {
  const { git, write, commit, base, check } = fixture(t);
  function inspect() {
    const sha = commit();
    return check(
      ['--final', '--enforce'],
      '',
      runner(git, write, { base: { ref: 'test', sha: base }, head: { sha } })
    );
  }
  write('.changeset/old.md', 'malformed');
  assert.notEqual(inspect().exitCode, 0);
  git('rm', '.changeset/old.md');
  assert.notEqual(inspect().exitCode, 0);
});

test('a mobile release can mirror the package version and refresh only changelog timestamp', t => {
  const { git, commit, write, check } = fixture(t);
  const mirror = (version, day) => {
    write(
      'packages/mobile/package.json',
      JSON.stringify({ name: '@groupi/mobile', version })
    );
    write('packages/mobile/app.config.ts', `  version: '${version}',`);
    write(
      'packages/mobile/android/app/build.gradle',
      `        versionName "${version}"`
    );
    write(
      'packages/mobile/ios/Groupi.xcodeproj/project.pbxproj',
      ` MARKETING_VERSION = ${version};`
    );
    write(
      'packages/mobile/ios/Groupi/Info.plist',
      `<key>CFBundleShortVersionString</key>\n    <string>${version}</string>`
    );
    write(
      'packages/web/lib/_generated-changelog.ts',
      ` * Generated: 2026-09-${day}T20:03:31.797Z\n */`
    );
  };
  mirror('0.4.0', 10);
  write('.changeset/mobile.md', note.replace('@groupi/web', '@groupi/mobile'));
  const base = commit();
  git('rm', '.changeset/mobile.md');
  mirror('0.4.1', 11);
  const version = () =>
    check(
      ['--final', '--enforce'],
      '',
      runner(git, write, {
        base: { ref: 'main', sha: base },
        head: { ref: 'changeset-release/main', sha: commit() },
        user: { login: 'github-actions[bot]', type: 'Bot' },
      })
    );
  assert.equal(version().exitCode, 0);
  write('packages/mobile/app.config.ts', "  version: '0.4.1',\n  unsafe: true");
  assert.equal(version().exitCode, 1);
});

test('web release mirrors only the new Markdown entry and preserves prior TypeScript', t => {
  const { git, write, commit, check } = fixture(t);
  const path = 'packages/web/lib/_generated-changelog.ts';
  const manifest = version =>
    write(
      'packages/web/package.json',
      JSON.stringify({ name: '@groupi/web', version })
    );
  const prior = { version: '1.0.0', date: '', changes: [] };
  const render = entries =>
    ' * Generated: 2026-10-25T17:43:17.021Z\n */\nexport const changelog: ChangelogEntry[] = ' +
    JSON.stringify(entries, null, 2) +
    ';\n';
  const heading = '# @groupi/web\n\n';
  manifest('1.0.0');
  write('packages/web/CHANGELOG.md', heading + '## 1.0.0\n');
  write(path, render([prior]));
  write('.changeset/empty.md', '---\n---\n');
  const base = commit();
  git('rm', '.changeset/old.md', '.changeset/empty.md');
  manifest('1.0.1');
  write(
    'packages/web/CHANGELOG.md',
    heading +
      '## 1.0.1\n\n### Patch Changes\n\n- abc1234: Fix calendar editing.\n\n## 1.0.0\n'
  );
  const release = content => {
    write(path, content);
    return check(
      ['--final', '--enforce'],
      '',
      runner(git, write, {
        base: { ref: 'main', sha: base },
        head: { ref: 'changeset-release/main', sha: commit() },
        user: { login: 'github-actions[bot]', type: 'Bot' },
      })
    );
  };
  const generated = render([
    {
      version: '1.0.1',
      date: '',
      changes: [{ type: 'fixed', items: ['Fix calendar editing.'] }],
    },
    prior,
  ]);
  assert.equal(release(generated).exitCode, 0);
  assert.equal(release(generated.replace('calendar', 'different')).exitCode, 1);
  assert.equal(release(generated + 'run();').exitCode, 1);
});

test('a release preserves paragraphs, wrapped lines and nested lists as separate generator items', t => {
  const { git, write, commit, check } = fixture(t);
  // Freeze the four pending web summaries so the test survives their release.
  const summaries = [
    [
      'Add formal Groups across web, mobile, the developer API, and CLI, with managed',
      'membership, applications, joining questionnaires, persistent Group tools, and',
      'explicit announcements. Keep Group Event visibility separate from invitations,',
      'Event membership, and RSVP. New Event attendees start Pending, and ownership',
      'transfers require recipient acceptance. Require explicit resolution of owned',
      'Groups and Events before account deletion.',
    ],
    [
      'Add private invite lists across web, mobile, the developer API, and CLI. Manage',
      'saved selections and explicitly send ordinary event invitations from an editable',
      'recipient draft, with inline creation and protected retries. Anonymize deleted',
      'recipients and provide Needs attention repair without changing event membership',
      'or RSVP.',
    ],
    [
      'Simplify Groups on web and mobile. Find invitations in their own tab, see a compact Members preview and upcoming events on Group home, and create Group events with the standard Event wizard.',
      '',
      'Read and pin posts, polls, forms, and lists in one feed on Group and Event pages. Group settings follow the Event settings layout and put Forms, Lists, and Polls together under Content. Discord setup in Add-ons guides managers through linking an account and choosing a server and channel by name.',
    ],
    [
      'Fix attached tabs, compact RSVP and date controls, notification and presence indicators, unwanted surface borders, and duplicate event feedback. Move event ownership/deletion and Group management into permission-aware settings and menus.',
      '',
      'Replace event loading text with responsive skeletons that match the event page and logistics preview.',
    ],
    [
      'Explain the release.',
      '',
      '**Web:**',
      '- Improve navigation.',
      '- Keep link handling.',
    ],
  ];
  const path = 'packages/web/lib/_generated-changelog.ts';
  const manifest = version =>
    write(
      'packages/web/package.json',
      JSON.stringify({ name: '@groupi/web', version })
    );
  const prior = { version: '1.0.0', date: '', changes: [] };
  const render = entries =>
    ' * Generated: 2026-10-25T17:43:17.021Z\n */\nexport const changelog: ChangelogEntry[] = ' +
    JSON.stringify(entries, null, 2) +
    ';\n';
  const heading = '# @groupi/web\n\n';
  manifest('1.0.0');
  write('packages/web/CHANGELOG.md', heading + '## 1.0.0\n');
  write(path, render([prior]));
  const paths = summaries.map((lines, i) => {
    const file = '.changeset/web-' + i + '.md';
    write(file, "---\n'@groupi/web': minor\n---\n\n" + lines.join('\n'));
    return file;
  });
  const base = commit();
  git('rm', ...paths);
  manifest('1.1.0');
  const release = (lines, items) => {
    write(
      'packages/web/CHANGELOG.md',
      heading +
        '## 1.1.0\n\n### Minor Changes\n\n' +
        lines
          .map(([first, ...rest]) =>
            ['- abc1234: ' + first, ...rest.map(l => (l ? '  ' + l : ''))].join(
              '\n'
            )
          )
          .join('\n\n') +
        '\n\n## 1.0.0\n'
    );
    write(
      path,
      render([
        { version: '1.1.0', date: '', changes: [{ type: 'added', items }] },
        prior,
      ])
    );
    return check(
      ['--final', '--enforce'],
      '',
      runner(git, write, {
        base: { ref: 'main', sha: base },
        head: { ref: 'changeset-release/main', sha: commit() },
        user: { login: 'github-actions[bot]', type: 'Bot' },
      })
    );
  };
  const items = summaries.flat().filter(Boolean);
  assert.equal(release(summaries, items).exitCode, 0);
  assert.equal(release(summaries, items.slice(0, -1)).exitCode, 1);
  const truncated = summaries.map(lines => lines.slice(0, 1));
  assert.equal(release(truncated, truncated.flat()).exitCode, 1);
});

test('web Playwright fixtures are test-only, application fixtures still need coverage', t => {
  const { write, check } = fixture(t);
  write('packages/web/e2e/fixtures/base.fixture.ts', 'test fixture');
  assert.equal(check().exitCode, 0);
  write('packages/web/app/fixtures/base.fixture.ts', 'product code');
  assert.notEqual(check().exitCode, 0);
});
