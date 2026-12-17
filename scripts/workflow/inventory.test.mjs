import { performance } from 'node:perf_hooks';
import process from 'node:process';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  realpathSync,
  mkdirSync,
  symlinkSync,
  writeFileSync,
  readFileSync,
  statSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'inventory ')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo'),
    linked = join(root, 'linked path'),
    state = join(root, '.local/state/groupi');
  const env = {
    GIT_COMMITTER_DATE: '2001-01-01T00:00:00Z',
    HOME: root,
    PATH: join(root, 'bin'),
    GIT_CONFIG_NOSYSTEM: '1',
  };
  mkdirSync(env.PATH);
  mkdirSync(cwd);
  symlinkSync(
    execFileSync('which', ['git'], { encoding: 'utf8' }).trim(),
    join(env.PATH, 'git')
  );
  const git = (...args) =>
    execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'test');
  git(
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '--allow-empty',
    '-qm',
    'private-message'
  );
  git('worktree', 'add', '-q', '-b', 'topic', linked);
  const run = (...args) => {
    const result = spawnSync(
      process.execPath,
      [join(import.meta.dirname, 'inventory.mjs'), '--json', ...args],
      { cwd, env, encoding: 'utf8' }
    );
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.doesNotMatch(result.stdout, /private-message|secret-value/);
    return JSON.parse(result.stdout);
  };
  return { root, cwd, linked, env, state, git, run };
}
test('offline inventory distinguishes dirty, missing and unavailable evidence without refreshing Git indexes', t => {
  const { run, linked, git } = fixture(t);
  writeFileSync(join(linked, '.env'), 'secret-value');
  const index = git('-C', linked, 'rev-parse', '--git-path', 'index');
  const before = statSync(index).mtimeMs;
  const [main, topic] = run().worktrees;
  assert.notEqual(main.id, topic.id);
  assert.equal(topic.checkout, linked);
  assert.equal(topic.dirty, true);
  assert.equal(topic.prStatus, 'offline');
  assert.ok(
    topic.flags.includes('Unknown') && topic.flags.includes('Protected')
  );
  assert.equal(statSync(index).mtimeMs, before);
  renameSync(linked, linked + ' moved');
  const missing = run().worktrees[1];
  assert.equal(missing.id, topic.id);
  assert.ok(missing.flags.includes('Missing'));
  assert.equal(missing.dirty, null);
});
test('private picker survives corrupt cache, preserves pins and selected identity, blocks unsafe state', t => {
  const { state, run, git, root } = fixture(t);
  const topic = run().worktrees[1];
  const index = join(state, 'index.json');
  assert.equal(statSync(index).mode & 0o777, 0o600);
  const pins = join(state, 'pins.json');
  writeFileSync(pins, JSON.stringify({ schemaVersion: 1, ids: [topic.id] }), {
    mode: 0o600,
  });
  writeFileSync(index, '{');
  git('worktree', 'add', '-q', '-b', 'another', join(root, 'aaa'));
  const refreshed = run('--selected', topic.id);
  assert.equal(refreshed.selectedId, topic.id);
  assert.equal(refreshed.worktrees.find(w => w.id === topic.id).pinned, true);
  const samples = [];
  for (let i = 0; i < 10; i++) {
    const start = performance.now();
    const warm = run('--cached', '--selected', topic.id);
    samples.push(performance.now() - start);
    assert.equal(warm.selectedId, topic.id);
    assert.equal(warm.cached, true);
  }
  t.diagnostic('Warm CLI ms ' + samples.map(Math.round).join(', '));
  assert.ok(samples.sort((a, b) => a - b)[5] < 300);
  writeFileSync(pins, '{');
  assert.ok(
    run().worktrees.every(
      w => w.pinned === null && w.flags.includes('Protected')
    )
  );
  renameSync(index, index + '.old');
  symlinkSync(pins, index);
  assert.equal(run().indexStatus, 'unavailable');
  assert.equal(readFileSync(pins, 'utf8'), '{');
});
test('matches squash evidence only against the same repository, target, branch and published revision', t => {
  const { git, env, run, linked } = fixture(t);
  git('remote', 'add', 'origin', 'git@github.com:groupi-app/groupi.git');
  const sha = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/topic', sha);
  const repo = { full_name: 'groupi-app/groupi' };
  const pr = {
    number: 55,
    state: 'closed',
    head: { ref: 'topic', sha, repo },
    base: { ref: 'test', repo },
    merged_at: '2026-01-01T10:00:00Z',
    merge_commit_sha: 'a'.repeat(40),
  };
  writeFileSync(
    join(env.PATH, 'gh'),
    "#!/bin/sh\necho '" + JSON.stringify([pr]) + "'\n",
    { mode: 0o700 }
  );
  assert.equal(run().worktrees[1].prStatus, 'offline');
  assert.ok(run('--online').worktrees[1].flags.includes('Merged'));
  git(
    '-C',
    linked,
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '--allow-empty',
    '-qm',
    'new'
  );
  const changed = run('--online').worktrees[1];
  assert.equal(changed.unpublished, 1);
  assert.ok(!changed.flags.includes('Merged'));
});
test('ambiguous Rex sessions and task owners retain activity without assuming a unique owner', t => {
  const { state, run, env, linked } = fixture(t);
  const topic = run().worktrees[1];
  for (const taskId of ['task1', 'task2']) {
    const folder = join(state, 'tasks', taskId);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    writeFileSync(
      join(folder, 'association.json'),
      JSON.stringify({
        schemaVersion: 1,
        taskId,
        checkoutId: topic.id,
        branch: 'topic',
        head: topic.head,
        status: taskId === 'task1' ? 'waiting' : 'completed',
        updatedAt: '2026-01-01T00:00:00Z',
        target: 'main',
        body: 'secret-value',
      }),
      { mode: 0o600 }
    );
  }
  writeFileSync(
    join(env.PATH, 'rex'),
    `#!/bin/sh
[ "$1" = "--autostart=false" ] || exit 1
shift
case "$1 $2" in
"whoami --json") echo '{"host_id":"local"}';;
"session list") echo '{"sessions":[{"session_id":"session:one"},{"session_id":"session:two"}]}';;
"block ls") echo '{"blocks":[{"host_id":"local","creator_name":"com.superlogical.terminal","block_id":"block:1"}]}';;
"block call") echo '{"foreground":{"cwd":"${linked}","argv":"secret-value"}}';;
esac`,
    { mode: 0o700 }
  );
  const result = run().worktrees[1];
  assert.deepEqual(result.sessions, ['session:one', 'session:two']);
  assert.equal(result.ambiguous, true);
  assert.ok(
    ['Active', 'Waiting', 'Completed', 'Unknown', 'Protected'].every(f =>
      result.flags.includes(f)
    )
  );
  assert.doesNotMatch(
    readFileSync(join(state, 'index.json'), 'utf8'),
    /secret-value/
  );
});
test('offline volumes and interrupted index updates stay uncertain until a successful retry', t => {
  const { run, linked, state, git } = fixture(t);
  const root = join('/Volumes', 'fixture-unavailable', 'repo');
  const admin = git('-C', linked, 'rev-parse', '--git-dir');
  writeFileSync(join(admin, 'gitdir'), join(root, '.git') + '\n');
  const first = run();
  assert.equal(first.worktrees[1].pathStatus, 'unknown');
  const lock = join(state, 'index.lock');
  writeFileSync(lock, 'busy', { mode: 0o600 });
  assert.equal(run().indexStatus, 'unavailable');
  renameSync(lock, lock + '.finished');
  assert.equal(run().indexStatus, 'ready');
  writeFileSync(join(state, 'pins.json'), 'false', { mode: 0o600 });
  assert.equal(run().worktrees[0].pinned, null);
});
test('declines a state location inside a registered checkout', t => {
  const { env, linked, run } = fixture(t);
  env.XDG_STATE_HOME = linked;
  const report = run();
  assert.equal(report.indexStatus, 'unavailable');
  assert.throws(() => statSync(join(linked, 'groupi')), { code: 'ENOENT' });
});

function proposal(f, id, ...args) {
  const result = spawnSync(
    process.execPath,
    [join(import.meta.dirname, 'plan.mjs'), '--json', '--id', id, ...args],
    { cwd: f.cwd, env: f.env, encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.doesNotMatch(
    result.stdout,
    /secret-value|private-message|\.env\.private/
  );
  return JSON.parse(result.stdout);
}
test('proposal refreshes the selected registration and protects ignored secrets without exposing names or content', t => {
  const f = fixture(t);
  const [main, topic] = f.run().worktrees;
  writeFileSync(join(f.cwd, '.git/info/exclude'), '.env*\n');
  writeFileSync(join(f.linked, '.env.private'), 'secret-value');
  const plan = proposal(f, topic.id);
  assert.equal(plan.identity.checkout, f.linked);
  assert.equal(plan.authorized, false);
  assert.equal(plan.review, 'protected');
  assert.deepEqual(plan.ignored.categories, ['environment']);
  assert.equal(plan.size.bytes, null);
  assert.match(plan.statusFingerprint, /^[0-9a-f]{64}$/);
  assert.ok(proposal(f, main.id).risks.includes('primary'));
  writeFileSync(join(f.linked, 'new'), 'private-message');
  const changed = proposal(f, topic.id, '--size');
  assert.ok(changed.risks.includes('dirty'));
  assert.notEqual(changed.statusFingerprint, plan.statusFingerprint);
  assert.ok(changed.size.bytes > 0);
  renameSync(f.linked, f.linked + ' moved');
  assert.equal(proposal(f, topic.id).review, 'inspect missing registration');
});
test('suggests review only for confirmed inactivity, published revisions and matching GitHub evidence', t => {
  const f = fixture(t);
  const { git, env, state, run } = f;
  const topic = run().worktrees[1];
  git('remote', 'add', 'origin', 'git@github.com:groupi-app/groupi.git');
  git('update-ref', 'refs/remotes/origin/topic', topic.head);
  const repo = { full_name: 'groupi-app/groupi' };
  const old = days => new Date(Date.now() - days * 86400000).toISOString();
  const pr = {
    number: 55,
    state: 'closed',
    head: { ref: 'topic', sha: topic.head, repo },
    base: { ref: 'test', repo, sha: 'b'.repeat(40) },
    merged_at: old(70),
    updated_at: old(69),
    merge_commit_sha: 'a'.repeat(40),
  };
  const fake = (name, body) =>
    writeFileSync(join(env.PATH, name), '#!/bin/sh\n' + body, { mode: 0o700 });
  fake(
    'rex',
    `[ "$1" = "--autostart=false" ] || exit 1
shift
case "$1" in
 whoami) echo '{"host_id":"local"}';;
 session) echo '{"sessions":[]}';;
 esac`
  );
  fake('lsof', `printf 'p42\\0\\nfcwd\\0n/\\0\\n'`);
  const dir = join(state, 'tasks', 'old');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let remoteHead = topic.head;
  function preview(days, prs = [pr], status = 'completed') {
    fake(
      'gh',
      `case "$*" in
 *git/ref/heads/topic*) echo '${remoteHead}';;
 *git/ref/heads/test*) echo '${pr.base.sha}';;
 *) echo '${JSON.stringify(prs)}';;
 esac`
    );
    writeFileSync(
      join(dir, 'association.json'),
      JSON.stringify({
        schemaVersion: 1,
        taskId: 'old',
        checkoutId: topic.id,
        head: topic.head,
        branch: 'topic',
        status,
        target: 'test',
        updatedAt: old(days),
      }),
      { mode: 0o600 }
    );
    return proposal(f, topic.id, '--online');
  }
  assert.equal(preview(6).review, 'protected');
  assert.equal(preview(8).review, 'review merged work');
  assert.equal(
    preview(70, [{ ...pr, base: { ...pr.base, ref: 'main' } }]).review,
    'protected'
  );
  assert.equal(
    preview(70, [{ ...pr, head: { ...pr.head, sha: 'd'.repeat(40) } }]).review,
    'protected'
  );
  const closed = [{ ...pr, merged_at: null }];
  assert.equal(preview(29, closed).review, 'protected');
  assert.match(preview(31, closed).review, /unmerged.*loss/);
  assert.equal(preview(59, []).review, 'protected');
  assert.match(preview(61, []).review, /ownership/);
  remoteHead = 'f'.repeat(40);
  assert.equal(preview(61, []).review, 'protected');
  assert.equal(preview(61, [], 'waiting').review, 'protected');
  fake('lsof', `printf 'p42\\0\\nfcwd\\0n${f.linked}\\0\\n'`);
  assert.equal(preview(70).review, 'protected');
  fake('lsof', 'exit 1');
  assert.equal(preview(70).operation, null);
  fake('lsof', `printf 'p42\\0\\nfcwd\\0n/\\0\\n'`);
  assert.deepEqual(preview(70).operation, [
    'git',
    'worktree',
    'remove',
    '--',
    f.linked,
  ]);
  git('worktree', 'lock', f.linked);
  assert.ok(preview(70).risks.includes('locked'));
  writeFileSync(
    join(state, 'pins.json'),
    JSON.stringify({ schemaVersion: 1, ids: [topic.id] }),
    { mode: 0o600 }
  );
  assert.ok(preview(70).risks.includes('pinned'));
});

test('active or waiting work survives revision drift as uncertain ownership alongside a completed task', t => {
  const f = fixture(t);
  const topic = f.run().worktrees[1];
  function associate(taskId, status, drift = {}) {
    const folder = join(f.state, 'tasks', taskId);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    writeFileSync(
      join(folder, 'association.json'),
      JSON.stringify({
        schemaVersion: 1,
        taskId,
        checkoutId: topic.id,
        branch: topic.branch,
        head: topic.head,
        target: 'test',
        status,
        updatedAt: '2025-01-01T00:00:00Z',
        ...drift,
      }),
      { mode: 0o600 }
    );
  }
  associate('done', 'completed');
  for (const [status, drift] of [
    ['active', { head: 'f'.repeat(40) }],
    ['waiting', { branch: 'other' }],
  ]) {
    associate('pending', status, drift);
    const [main, linked] = f.run().worktrees;
    assert.equal(main.ambiguous, false);
    assert.equal(linked.ambiguous, true);
    const plan = proposal(f, topic.id);
    assert.ok(plan.risks.includes('uncertain ownership or activity'));
    assert.equal(plan.operation, null);
  }
});
