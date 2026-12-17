import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  createStagingRolloutAdapter,
  currentStagingTest,
  stagingFileLedger,
  stagingPush,
} from './staging-rollout-adapter.mjs';

const revision = 'a'.repeat(40);
const request = {
  name: 'push',
  sha: revision,
  payload: {
    repository: { full_name: 'groupi-app/groupi', id: 15 },
    ref: 'refs/heads/test',
    before: 'b'.repeat(40),
    after: revision,
    created: false,
    deleted: false,
    forced: false,
  },
};

async function directory(t) {
  const path = await mkdtemp(join(tmpdir(), 'staging-ledger-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

test('trusted push input rejects mismatched repository, refs and untrusted events', () => {
  const accepted = { kind: 'automatic', revision };
  assert.deepEqual(stagingPush(request, 15), accepted);
  assert.equal(stagingPush(request, 16), null);
  for (const override of [
    { forced: true },
    { ref: 'refs/heads/main' },
    { after: 'c'.repeat(40) },
  ]) {
    assert.equal(
      stagingPush(
        { ...request, payload: { ...request.payload, ...override } },
        15
      ),
      null
    );
  }
  assert.equal(
    stagingPush({ ...request, name: 'workflow_dispatch' }, 15),
    null
  );
});

test('protected ref lookup pins its URL and rejects redirected responses without leaking credentials', async () => {
  const fetcher = async (url, options) => {
    assert.equal(
      url,
      'https://api.github.com/repos/groupi-app/groupi/git/refs/heads/test'
    );
    assert.equal(options.redirect, 'error');
    return Response.json({
      ref: 'refs/heads/test',
      object: { type: 'commit', sha: revision },
    });
  };
  assert.equal(await currentStagingTest({ fetcher }), revision);
  await assert.rejects(
    currentStagingTest({
      token: 'private sentinel',
      fetcher: async () => {
        throw new Error('private sentinel');
      },
    }),
    /^Error: Protected test head unavailable$/
  );
});

test('a durable lease prevents concurrent writers and holds on uncertain outcomes', async t => {
  const path = await directory(t);
  const first = stagingFileLedger(path);
  const second = stagingFileLedger(path);
  await first.withExclusiveRollout(async () => {
    assert.equal(await first.claim(revision), true);
    await assert.rejects(
      second.withExclusiveRollout(assert.fail),
      /lease held/
    );
    assert.equal(await second.recordCandidate(revision), true);
    assert.equal(await first.recordCandidate(revision), false);
    return { status: 'verified' };
  });
  await second.withExclusiveRollout(async () => {
    assert.equal(await second.claim(revision), false);
    return { status: 'owner-review' };
  });
  await assert.rejects(first.withExclusiveRollout(assert.fail), /lease held/);
});

test('alias drift blocks assignment after an earlier inspection', async t => {
  let actual = 'dpl_prior';
  const provider = {
    verifyExclusiveWriters: async () => true,
    readAlias: async () => actual,
    readPreview: async ({ projectId, deploymentId }) => ({
      projectId,
      deploymentId,
      environment: 'preview',
      branch: 'test',
    }),
    inspect: async () => ({}),
    assignAlias: async () => assert.fail('unexpected alias mutation'),
  };
  const adapter = createStagingRolloutAdapter({
    provider,
    projectId: 'prj_staging',
    ledger: stagingFileLedger(await directory(t)),
    currentTest: async () => revision,
    verifyMerge: async () => true,
    authorizedPush: stagingPush(request, 15),
  });
  await adapter.withExclusiveRollout(async () => {
    assert.equal(await adapter.claim(stagingPush(request, 15)), true);
    const previous = await adapter.inspect();
    actual = 'dpl_overtook';
    await assert.rejects(
      adapter.routeAlias({ expected: 'dpl_prior', next: 'dpl_new' }),
      /alias drift/i
    );
    await assert.rejects(
      adapter.containWeb(previous, { deploymentId: 'dpl_new' }),
      /alias drift/i
    );
    return { status: 'owner-review' };
  });
});
