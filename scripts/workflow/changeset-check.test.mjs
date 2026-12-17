import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./changeset-check.mjs', import.meta.url));
const note = "---\n'@groupi/web': patch\n---\nFix calendar editing.";
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'changeset-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' };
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
  const event = {
    GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_EVENT_PATH: git('rev-parse', '--absolute-git-dir') + '/pr.json',
  };
  const pr = {
    base: { ref: 'main', sha: base, repo: { full_name: 'groupi-app/groupi' } },
    head: { ref: 'test', sha: head, repo: { full_name: 'fork/groupi' } },
  };
  const setPR = () =>
    write('.git/pr.json', JSON.stringify({ pull_request: pr }));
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
