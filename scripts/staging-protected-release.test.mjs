import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, now, repository } from './staging-github-ledger.fixture.mjs';
import { runProtectedRelease } from './staging-protected-release.mjs';

function setup() {
  const evidence = fixture({ requestKind: 'manual', repositoryId: 645521167 });
  const unused = () => assert.fail('unexpected probe');
  const { revision, repositoryId, repository: full_name } = evidence.approval;
  const input = {
    cwd: process.cwd(),
    fetcher: unused,
    browserTypes: {
      chromium: { launch: unused },
      firefox: { launch: unused },
      webkit: { launch: unused },
    },
    clock: () => now,
    readController: () => evidence.approval,
    readPush: () => ({
      name: 'push',
      sha: revision,
      payload: {
        repository: { id: repositoryId, full_name },
        ref: 'refs/heads/test',
        created: false,
        deleted: false,
        forced: false,
        before: '4'.repeat(40),
        after: revision,
      },
    }),
    readEvidence: () => evidence,
    currentTest: () => revision,
    verifyMerge: binding =>
      binding.pullRequest === 582 &&
      binding.revision === revision &&
      binding.repositoryId === repositoryId,
    transport: repository(),
    provider: {
      verifyExclusiveWriters: () => true,
      readAlias: () => {
        throw new Error('private provider response');
      },
    },
    controls: {
      read: () => ({ paused: false, reconciled: true, healthy: true }),
      verifyOwner: () => true,
    },
  };
  return input;
}

test('protected release binds controller identity independently of a valid manifest', async () => {
  const input = setup();
  const original = input.readController();
  for (const key of [
    'repository',
    'repositoryId',
    'controllerRef',
    'controller',
    'workflowId',
    'runId',
    'runAttempt',
    'ownerId',
    'projectId',
    'policy',
    'tests',
    'requestKind',
  ]) {
    input.readController = () => ({ ...original, [key]: null });
    assert.equal(
      (await runProtectedRelease(input)).status,
      'blocked-admission',
      key
    );
  }
  assert.deepEqual(input.transport.history(), []);
});

test('a forged push, stale approval or failed independent merge cannot claim', async () => {
  for (const override of [
    { readPush: () => ({ name: 'pull_request' }) },
    { clock: () => now + 1000 },
    { verifyMerge: () => false },
    { currentTest: () => 'f'.repeat(40) },
    { controls: undefined },
    { fetcher: undefined },
    { browserTypes: {} },
    { provider: { verifyExclusiveWriters: () => false } },
  ]) {
    const input = { ...setup(), ...override };
    await runProtectedRelease(input);
    assert.deepEqual(input.transport.history(), []);
  }
});

test('a protected manual release retains its claim after provider inspection fails', async () => {
  const input = setup();
  const result = await runProtectedRelease(input);
  assert.equal(result.status, 'owner-review');
  assert.doesNotMatch(JSON.stringify(result), /private provider/);
  assert.equal(input.transport.history()[0].status, 'held');
  await runProtectedRelease(input);
  assert.equal(input.transport.history().length, 1);
});
