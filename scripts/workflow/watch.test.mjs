import process from 'node:process';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

function fixture(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'watch-')));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const now = Date.now() - 30000;
  const iso = (ms = 0) => new Date(now + ms).toISOString();
  const head = 'a'.repeat(40);
  const sample = {
    repository: 'groupi-app/groupi',
    pr: 123,
    owner: 'lead',
    taskId: 'task',
    authorized: true,
    draft: true,
    fork: false,
    head,
    base: 'b'.repeat(40),
    observedAt: iso(),
    state: 'open',
    native: { state: 'active', lastSync: iso() },
    events: [],
  };
  function cli(action, overrides, code = 0) {
    const r = spawnSync(
      process.execPath,
      [join(import.meta.dirname, 'watch.mjs'), action, '--json', '--pr', '123'],
      {
        encoding: 'utf8',
        cwd,
        env: { HOME: cwd, XDG_STATE_HOME: cwd },
        input: overrides && JSON.stringify({ ...sample, ...overrides }),
      }
    );
    assert.equal(r.status, code, r.stderr + r.stdout);
    assert.doesNotMatch(r.stdout, /ghp_fixture/);
    return JSON.parse(r.stdout);
  }
  return { cwd, cli, iso, head };
}

test('preview includes drafts and identifies missing manual coverage without writing', t => {
  const { cwd, cli } = fixture(t);
  const preview = cli('plan', { native: null }, 2);
  assert.equal(preview.watch.eligible, true);
  assert.equal(preview.watch.health, 'unverified');
  assert.match(preview.checks[0].reason, /Linked items/);
  assert.equal(cli('plan', { authorized: false }, 2).watch.eligible, false);
  assert.equal(existsSync(join(cwd, 'groupi')), false);
});

test('serialize one coordinator, deduplicate review replay and fence changed heads', t => {
  const { cli, iso, head } = fixture(t);
  const review = {
    id: 'review-1',
    kind: 'review',
    status: 'requested',
    head,
    body: 'ghp_fixture',
  };
  const events = [review, review];
  assert.equal(cli('observe', { events }).newEvents.length, 1);
  assert.equal(cli('observe', { events }).newEvents.length, 0);
  cli('observe', { owner: 'other', observedAt: iso(1) }, 2);
  cli('observe', { taskId: 'other', observedAt: iso(1) }, 2);
  const next = cli('observe', {
    head: 'c'.repeat(40),
    observedAt: iso(2),
    events,
    fork: true,
  });
  assert.deepEqual(next.watch.events, []);
  assert.equal(next.watch.generation, 2);
  assert.equal(next.watch.fork, true);
  cli('observe', { events }, 2);
  assert.equal(cli('status').watch.head, 'c'.repeat(40));
});

test('report missed cycles and recover after sleep or expired access without clearing deliberate stops', t => {
  const { cli, iso } = fixture(t);
  const active = { state: 'active', lastSync: iso() };
  const read = (n, changes = {}) =>
    cli('observe', { observedAt: iso(n), ...changes }, 2).watch;
  assert.equal(
    read(0, { native: { ...active, lastSync: iso(-150000) } }).health,
    'stale'
  );
  assert.equal(read(1, { connection: 'sleeping' }).health, 'sleeping');
  assert.equal(read(2, { connection: 'expired' }).health, 'expired');
  assert.equal(
    read(3, { native: { ...active, commentWakes: 10 } }).health,
    'exhausted'
  );
  assert.equal(
    read(4, { native: { ...active, readFailures: 8 } }).health,
    'exhausted'
  );
  const recovered = cli('observe', {
    observedAt: iso(5),
    native: { ...active, lastSync: iso(5) },
  }).watch;
  assert.equal(recovered.nextCheck, iso(120005));
  assert.equal(read(6, { native: { state: 'paused' } }).health, 'paused');
  assert.equal(read(7).health, 'paused');
  assert.equal(read(8, { native: { state: 'stopped' } }).health, 'stopped');
  assert.equal(read(9).health, 'stopped');
  assert.equal(cli('status', undefined, 2).watch.nextCheck, null);
});

test('release on closure and only observe authorized evidence on the immutable integration SHA', t => {
  const { cli, iso, head } = fixture(t);
  const sha = 'd'.repeat(40);
  const merge = {
    state: 'merged',
    integrationSha: sha,
    postMergeAuthorized: true,
  };
  assert.equal(cli('observe', { state: 'closed' }).watch.released, true);
  cli('observe', { observedAt: iso(-100) }, 2);
  const evidence = [
    { provider: 'github', sha, status: 'passed' },
    { provider: 'vercel', sha: head, status: 'passed' },
  ];
  const result = cli('observe', { ...merge, observedAt: iso(1), evidence }, 2);
  assert.equal(result.watch.released, true);
  assert.equal(result.watch.nextCheck, null);
  assert.deepEqual(result.watch.integration, {
    github: 'passed',
    vercel: 'unknown',
    staging: 'unknown',
    backend: 'unknown',
  });
  cli('observe', { ...merge, observedAt: iso(2), integrationSha: head }, 2);
  cli('observe', { observedAt: iso(3) }, 2);
  assert.equal(
    cli('observe', {
      ...merge,
      observedAt: iso(4),
      postMergeAuthorized: false,
      evidence,
    }).watch.integration,
    null
  );
});

test('missing telemetry offers manual guidance and malformed evidence cannot corrupt state', t => {
  const { cli, iso, head } = fixture(t);
  assert.match(cli('status', undefined, 2).checks[0].reason, /Linked items/);
  assert.equal(cli('plan', undefined, 2).watch.health, 'unverified');
  cli('observe', {});
  const item = { provider: 'github', sha: head, status: 'passed' };
  cli(
    'observe',
    {
      state: 'merged',
      integrationSha: head,
      postMergeAuthorized: true,
      observedAt: iso(1),
      evidence: [item, item],
    },
    2
  );
  assert.equal(cli('status').watch.health, 'healthy');
  cli('observe', { authorized: false, observedAt: iso(2) }, 2);
  assert.equal(cli('status').watch.observedAt, iso());
});

test('a new coordinator can observe a reopened PR after release', t => {
  const { cli, iso } = fixture(t);
  cli('observe', { state: 'closed' });
  const result = cli('observe', {
    owner: 'new',
    taskId: 'new',
    observedAt: iso(1),
  });
  assert.equal(result.watch.generation, 2);
  assert.equal(result.watch.owner, 'new');
});

test('a disconnected observation cannot replace the current revision or falsely release a watch', t => {
  const { cli, iso, head } = fixture(t);
  cli('observe', {});
  const result = cli(
    'observe',
    {
      observedAt: iso(1),
      connection: 'offline',
      head: 'd'.repeat(40),
      state: 'closed',
    },
    2
  );
  assert.equal(result.watch.head, head);
  assert.equal(result.watch.health, 'offline');
  assert.equal(cli('status', undefined, 2).watch.released, false);
});

test('only fresh manual resumption evidence clears the sticky stop', t => {
  const { cli, iso } = fixture(t);
  cli('observe', { native: { state: 'stopped' } }, 2);
  const native = { state: 'active', lastSync: iso(), manualResume: true };
  assert.equal(
    cli('observe', { observedAt: iso(1), native }, 2).watch.hold,
    'stopped'
  );
  assert.equal(
    cli('observe', {
      observedAt: iso(2),
      native: { ...native, lastSync: iso(2) },
    }).watch.hold,
    null
  );
  assert.equal(cli('status').watch.health, 'healthy');
});

test('a native stop during a failed read survives reconnect', t => {
  const { cli, iso } = fixture(t);
  cli('observe', {});
  cli(
    'observe',
    { observedAt: iso(1), connection: 'expired', native: { state: 'stopped' } },
    2
  );
  assert.equal(
    cli('observe', { observedAt: iso(2) }, 2).watch.health,
    'stopped'
  );
});
