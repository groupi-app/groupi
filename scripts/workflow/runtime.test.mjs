import process from 'node:process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';
import { manageRuntime } from './runtime.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

function cli(...args) {
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('./runtime.mjs', import.meta.url)),
      ...args,
      '--json',
    ],
    { encoding: 'utf8' }
  );
  const report = JSON.parse(result.stdout);
  assert.equal(report.exitCode, result.status);
  return report;
}

test('inspection leaves unverified runtime evidence open and live effects disabled', () => {
  const report = cli('status', '--port', '38889');
  assert.match(report.identity.head, /^[a-f0-9]{40}$/);
  assert.equal(report.runtime.port, 38889);
  assert.equal(report.runtime.backend, null);
  assert.equal(report.exitCode, 2);
  for (const args of [
    ['start', '--web'],
    ['stop', '--id', 'owned'],
    ['status', '--port', '0'],
  ]) {
    assert.equal(cli(...args).exitCode, 2);
  }
});

const request = {
  action: 'start',
  checkout: '/one',
  head: 'a'.repeat(40),
  backend: 'isolated',
  owner: 'agent',
  consumer: 'task',
  authorized: true,
  reviewed: true,
  mutations: [],
};
function simulation() {
  const leases = new Map(),
    listeners = new Map(),
    signals = [];
  const host = {
    locked: (key, fn) =>
      fn({ current: leases.get(key), save: value => leases.set(key, value) }),
    launchWeb: ({ host, port, checkout }) => {
      assert.equal(host, '127.0.0.1');
      if (listeners.has(port)) return null;
      const proc = {
        pid: port,
        started: 'today',
        cwd: checkout,
        executable: 'web',
      };
      listeners.set(port, proc);
      return proc;
    },
    inspect: port => listeners.get(port),
    evidence: () => ({
      ready: true,
      source: request.head,
      backend: 'isolated',
      backendRevision: request.head,
      isolated: true,
    }),
    stopIfSame: proc => {
      signals.push(proc.pid);
      return listeners.delete(proc.pid);
    },
  };
  return {
    host,
    leases,
    listeners,
    signals,
    run: options => manageRuntime(host, { ...request, ...options }),
  };
}

test('only reviewed authorized web launches acquire distinct loopback ports across checkouts', async () => {
  const { run, listeners, leases } = simulation();
  for (const denied of [{ authorized: false }, { reviewed: false }])
    assert.equal((await run(denied)).status, 'blocked');
  assert.equal(listeners.size, 0);
  assert.equal((await run()).url, 'http://127.0.0.1:3000');
  assert.equal((await run({ checkout: '/two' })).url, 'http://127.0.0.1:3001');
  assert.equal(leases.size, 2);
});

test('failed, cancelled or mismatched startup hides URL and retains sanitized evidence', async () => {
  for (const evidence of [
    () => {
      throw Error('private');
    },
    () => {
      throw new globalThis.DOMException('private', 'AbortError');
    },
    () => ({ ready: true }),
    () => ({
      source: request.head,
      ready: true,
      isolated: true,
      backend: 'isolated',
      backendRevision: 'other',
    }),
  ]) {
    const { host, run, leases, signals } = simulation();
    host.evidence = evidence;
    const result = await run();
    assert.equal(result.url, undefined);
    assert.equal(result.status, 'blocked');
    assert.ok(leases.get('/one').diagnostic);
    assert.doesNotMatch(JSON.stringify(leases.get('/one')), /private/);
    assert.deepEqual(signals, [3000]);
  }
});

test('compatible consumers share a lease until the last release', async () => {
  const { run, signals } = simulation();
  const {
    lease: { id },
  } = await run();
  assert.equal(
    (await run({ consumer: 'next', head: 'b'.repeat(40) })).status,
    'blocked'
  );
  assert.equal(
    (await run({ consumer: 'next', backend: 'other' })).status,
    'blocked'
  );
  assert.equal((await run({ consumer: 'next' })).status, 'ready');
  assert.equal((await run({ action: 'stop', id })).status, 'preserved');
  assert.deepEqual(signals, []);
  assert.equal(
    (await run({ action: 'stop', id, consumer: 'next' })).status,
    'stopped'
  );
  assert.deepEqual(signals, [3000]);
});

test('preserve borrowed, shared, review, expired, uncertain, recycled and handed off processes', async () => {
  for (const variation of [
    'borrowed',
    'shared',
    'review',
    'expired',
    'unknown',
    'recycled',
    'handoff',
    'stale owner',
  ]) {
    const { run, listeners, signals, leases } = simulation();
    const {
      lease: { id },
    } = await run();
    const current = leases.get('/one');
    if (variation === 'handoff')
      assert.equal((await run({ action: 'handoff', id })).status, 'preserved');
    else if (variation === 'recycled')
      listeners.set(3000, { ...current.process, started: 'later' });
    else if (variation === 'expired') current.expires = 0;
    else if (variation === 'stale owner') current.owner = 'other';
    else current.ownership = variation;
    await run({ action: 'stop', id });
    assert.deepEqual(signals, []);
  }
});

test('lease evidence survives CLI inspection and stays unverified without live attestation', async () => {
  const dir = mkdtempSync(resolve('.runtime-test-'));
  const previous = process.env.XDG_STATE_HOME;
  try {
    process.env.XDG_STATE_HOME = dir;
    const { host } = simulation();
    delete host.locked;
    const { checkout, head } = cli('status').identity;
    host.evidence = () => ({
      source: head,
      ready: true,
      isolated: true,
      backend: 'isolated',
      backendRevision: head,
    });
    const result = await manageRuntime(host, { ...request, checkout, head });
    const report = cli('status');
    assert.equal(report.runtime.recorded.id, result.lease.id);
    assert.deepEqual(report.runtime.recorded.consumers, ['task']);
    assert.equal(report.runtime.recorded.backend, 'isolated');
    assert.equal(report.exitCode, 2);
  } finally {
    if (previous === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('startup persistence failure releases only the new process and reports cleanup failure', async () => {
  for (const allowed of [true, false]) {
    const { host, run, listeners } = simulation();
    host.locked = (_, fn) =>
      fn({
        save() {
          throw Error('private');
        },
      });
    listeners.set(3000, { pid: 17 });
    if (!allowed) host.stopIfSame = () => false;
    const result = await run({});
    assert.equal(result.status, 'blocked');
    assert.equal(listeners.get(3000).pid, 17);
    assert.equal(listeners.has(3001), !allowed);
    assert.match(result.diagnostic, allowed ? /stopped/ : /cleanup failed/);
  }
});
