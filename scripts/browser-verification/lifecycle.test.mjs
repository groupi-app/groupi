import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expiryMs, openLifecycle } from './lifecycle.mjs';

const revision = 'a'.repeat(40);
const candidate = { id: 'candidate-1', kind: 'candidate', revision };

function setup(database = ':memory:', now = Date.now) {
  const owned = {};
  const adapter = {
    authorize: async claim => claim,
    acquire: async (kind, run) => {
      const resource = {
        id: kind + '-id',
        owner: run.runId,
        revision,
        target: 'preview',
        project: kind + '-project',
        ...(kind === 'backend' && {
          origin: 'https://backend-id.convex.cloud',
        }),
        ...(kind === 'web' && { origin: 'https://preview.vercel.app' }),
      };
      owned[kind] = resource;
      return resource;
    },
    inspect: async run => ({
      backend: { ...owned.backend, healthy: true, sourceRevision: revision },
      web: { ...owned.web, immutable: true, backendUrl: owned.backend.origin },
      isolation: {
        runId: run.runId,
        expiresAt: run.expiresAt,
        channels: ['email', 'push', 'discord', 'webhook'],
      },
    }),
    credentials: async run => ({
      owner: run.runId,
      expiresAt: run.expiresAt,
      fixtureKey: 'temporary',
    }),
    fence: async () => {},
    retireFixtures: async () => true,
    revoke: async () => {},
    inventory: async () =>
      Object.entries(owned).map(([kind, resource]) => ({ kind, ...resource })),
    destroy: async kind => {
      delete owned[kind];
    },
    confirmCleanup: async () => ({
      credentialsRevoked: true,
      deploymentsAbsent: true,
      evidenceId: 'cleanup-1',
    }),
  };
  const lifecycle = openLifecycle({
    database,
    now,
    adapter,
    projects: { backend: 'backend-project', web: 'web-project' },
  });
  return { lifecycle, adapter, owned };
}

test('an explicitly requested candidate gets a dedicated pair and a durable cleanup receipt', async () => {
  const { lifecycle, owned } = setup();
  const request = await lifecycle.admit(candidate);
  const pair = await lifecycle.provision(request.runId);
  assert.equal(pair.webOrigin, 'https://preview.vercel.app');
  assert.equal(pair.backendUrl, 'https://backend-id.convex.cloud');
  assert.equal(pair.credentials.fixtureKey, 'temporary');
  const receipt = await lifecycle.finish(request.runId);
  assert.equal(receipt.status, 'confirmed');
  assert.equal(receipt.evidenceId, 'cleanup-1');
  assert.equal(JSON.stringify(receipt).includes('temporary'), false);
  assert.deepEqual(await lifecycle.finish(request.runId), receipt);
  assert.deepEqual(owned, {});
  lifecycle.close();
});

test('wrong revision, alias drift and production identity cannot release fixture credentials', async t => {
  for (const scenario of ['revision', 'alias', 'production']) {
    await t.test(scenario, async () => {
      const { lifecycle, adapter } = setup();
      const inspect = adapter.inspect;
      adapter.inspect = async run => {
        const proof = await inspect(run);
        if (scenario === 'revision')
          proof.backend.sourceRevision = 'b'.repeat(40);
        if (scenario === 'alias') proof.web.origin = 'https://moved.vercel.app';
        if (scenario === 'production') proof.web.target = 'production';
        return proof;
      };
      let issued = false;
      adapter.credentials = async () => {
        issued = true;
      };
      const { runId } = await lifecycle.admit(candidate);
      await assert.rejects(
        lifecycle.provision(runId),
        /Preview provisioning failed/
      );
      assert.equal(issued, false);
      assert.equal((await lifecycle.finish(runId)).status, 'confirmed');
      lifecycle.close();
    });
  }
});

test('a lost create response still retires the owned partial pair', async () => {
  const { lifecycle, adapter, owned } = setup();
  const acquire = adapter.acquire;
  adapter.acquire = async (kind, run) => {
    const resource = await acquire(kind, run);
    if (kind === 'web') throw new Error('Connection dropped after create');
    return resource;
  };
  const { runId } = await lifecycle.admit(candidate);
  await assert.rejects(
    lifecycle.provision(runId),
    /Preview provisioning failed/
  );
  const receipt = await lifecycle.finish(runId);
  assert.equal(receipt.status, 'confirmed');
  assert.equal(receipt.webId, 'web-id');
  assert.deepEqual(owned, {});
  lifecycle.close();
});

test('lost runners are recovered at lease expiry and uncertain cleanup is retried', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'groupi-lifecycle-test-'));
  const database = join(directory, 'runs.sqlite');
  try {
    let time = 1000;
    const { lifecycle, adapter, owned } = setup(database, () => time);
    const { runId } = await lifecycle.admit(candidate);
    await lifecycle.provision(runId);
    lifecycle.close();
    const recovery = openLifecycle({
      database,
      now: () => time,
      adapter,
      projects: { backend: 'backend-project', web: 'web-project' },
    });
    assert.deepEqual(await recovery.sweep(), []);
    time += expiryMs;
    const confirm = adapter.confirmCleanup;
    adapter.confirmCleanup = async () => ({ deploymentsAbsent: false });
    assert.deepEqual(await recovery.sweep(), [
      { status: 'unconfirmed', runId },
    ]);
    adapter.confirmCleanup = confirm;
    const [receipt] = await recovery.sweep();
    assert.equal(receipt.status, 'confirmed');
    assert.deepEqual(await recovery.finish(runId), receipt);
    assert.deepEqual(owned, {});
    recovery.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('new staging work supersedes queued staging and preserves exact candidate requests', async () => {
  const { lifecycle, adapter } = setup();
  // Two acquired pairs fill capacity. A run cannot take a third slot even
  // when it fails readiness, until its cleanup can be confirmed.
  adapter.acquire = async () => {
    throw new Error('Unavailable');
  };
  adapter.confirmCleanup = async () => ({ deploymentsAbsent: false });
  const first = await lifecycle.admit(candidate);
  assert.deepEqual(await lifecycle.admit(candidate), first);
  await assert.rejects(
    lifecycle.admit({ ...candidate, revision: 'b'.repeat(40) }),
    /Conflicting request/
  );
  const second = await lifecycle.admit({ ...candidate, id: 'candidate-2' });
  await assert.rejects(lifecycle.provision(first.runId), /cleanup failed/);
  await assert.rejects(lifecycle.provision(second.runId), /cleanup failed/);
  const explicit = await lifecycle.admit({ ...candidate, id: 'candidate-3' });
  const staging = await lifecycle.admit({
    id: 'staging-1',
    kind: 'staging',
    generation: 1,
    revision,
  });
  const newer = await lifecycle.admit({
    id: 'staging-2',
    kind: 'staging',
    generation: 2,
    revision,
  });
  assert.deepEqual(await lifecycle.provision(newer.runId), {
    runId: newer.runId,
    status: 'queued',
  });
  assert.deepEqual(await lifecycle.provision(explicit.runId), {
    runId: explicit.runId,
    status: 'queued',
  });
  await assert.rejects(lifecycle.provision(staging.runId), /not queued/);
  lifecycle.close();
});
