import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import test from 'node:test';
import { commit, read } from './staging-github-ledger.mjs';
import { stagingGitHubTransport } from './staging-github-transport.mjs';

const branch = {
  repositoryNameWithOwner: 'groupi-app/groupi',
  branchName: 'shared-test-ledger',
};
const seed = 'a'.repeat(40);
const next = 'b'.repeat(40);
const held = {
  revision: 'c'.repeat(40),
  requestKind: 'automatic',
  approvalId: 1,
  runId: 2,
  runAttempt: 1,
  checkpoint: 'd'.repeat(64),
  status: 'held',
};

function github({ verifyHead = () => true, change, onWrite } = {}) {
  let oid = seed;
  let text = '[]';
  const calls = [];
  async function fetcher(url, options) {
    assert.equal(url, 'https://api.github.com/graphql');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer fixture');
    assert.equal(options.method, 'POST');
    const { query, variables } = JSON.parse(options.body);
    calls.push(query);
    if (query.includes('createCommitOnBranch')) {
      const { input } = variables;
      assert.deepEqual(input.branch, { id: 'protected-ref' });
      if (input.expectedHeadOid !== oid)
        return Response.json({ errors: [{ message: 'conflict' }] });
      oid = next;
      text = Buffer.from(
        input.fileChanges.additions[0].contents,
        'base64'
      ).toString();
      if (onWrite) return onWrite();
      return Response.json({
        data: { createCommitOnBranch: { commit: { oid } } },
      });
    }
    const blob = {
      byteSize: Buffer.byteLength(text),
      isBinary: false,
      isTruncated: false,
      text,
    };
    const entry = { name: 'releases.json', mode: 33188, object: blob };
    const repository = {
      databaseId: 645521167,
      nameWithOwner: branch.repositoryNameWithOwner,
      ref: {
        id: 'protected-ref',
        prefix: 'refs/heads/',
        name: branch.branchName,
        target: { oid, tree: { entries: [entry] } },
      },
    };
    change?.({ repository, ref: repository.ref, entry, blob });
    return Response.json({ data: { repository } });
  }
  return {
    calls,
    transport: stagingGitHubTransport({
      fetcher,
      token: 'fixture',
      verifyHead,
    }),
  };
}

test('bind the exact protected ref, compare against the prior tip and verify the committed bytes', async () => {
  const proofs = [];
  const { transport } = github({
    verifyHead: proof => {
      proofs.push(proof);
      return true;
    },
  });
  const state = await read(transport);
  state.history.push(held);
  await commit(transport, state);
  assert.equal(state.head, next);
  assert.deepEqual(await read(transport), state);
  assert.deepEqual(proofs.at(-1), {
    ...branch,
    repositoryId: 645521167,
    path: 'releases.json',
    oid: next,
    refId: 'protected-ref',
    contents: JSON.stringify([held]),
  });
});

test('refuse replacement repositories, wrong refs, unverified or incomplete snapshots', async () => {
  for (const change of [
    ({ repository }) => repository.databaseId++,
    ({ repository }) => (repository.nameWithOwner = 'other/groupi'),
    ({ ref }) => (ref.prefix = 'refs/tags/'),
    ({ ref }) => (ref.name = 'main'),
    ({ ref }) => (ref.id = null),
    ({ ref }) => (ref.target.oid = '0'.repeat(40)),
    ({ entry }) => (entry.mode = 40960),
    ({ entry }) => (entry.name = 'other.json'),
    ({ blob }) => (blob.isTruncated = true),
    ({ blob }) => (blob.isBinary = true),
    ({ blob }) => blob.byteSize++,
  ]) {
    await assert.rejects(read(github({ change }).transport), /unavailable/);
  }
  await assert.rejects(read(github({ verifyHead: () => 1 }).transport));
});

test('refuse a substituted branch or arbitrary file before sending credentials', async () => {
  const { calls, transport } = github();
  await assert.rejects(transport.readHead({ ...branch, path: 'other' }));
  await assert.rejects(
    transport.createCommitOnBranch({
      branch,
      expectedHeadOid: seed,
      message: { headline: 'Record Shared TEST release state' },
      fileChanges: {
        additions: [{ path: 'releases.json', contents: 'W10=' }],
        deletions: [{ path: 'other' }],
      },
    })
  );
  assert.equal(calls.length, 0);
});

test('two runners can race the same tip but only one compare-and-swap wins', async () => {
  const { transport, calls } = github();
  const states = await Promise.all([read(transport), read(transport)]);
  const attempts = await Promise.allSettled(
    states.map((state, i) => {
      state.history.push({ ...held, approvalId: i + 1 });
      return commit(transport, state);
    })
  );
  assert.equal(attempts.filter(a => a.status === 'fulfilled').length, 1);
  const current = await read(transport);
  assert.equal(current.history.length, 1);
  const writes = calls.filter(q => q.includes('createCommitOnBranch')).length;
  current.history[0].runId++;
  await assert.rejects(commit(transport, current));
  current.history = [];
  await assert.rejects(commit(transport, current));
  assert.equal(
    calls.filter(q => q.includes('createCommitOnBranch')).length,
    writes
  );
});

test('withdrawn independent trust blocks writes even after a good read', async () => {
  let trusted = true;
  const { transport, calls } = github({ verifyHead: () => trusted });
  const state = await read(transport);
  trusted = false;
  state.history.push(held);
  await assert.rejects(commit(transport, state));
  assert.equal(calls.filter(q => q.includes('createCommitOnBranch')).length, 0);
});

test('lost replies, partial GraphQL success and redirects never cause a retry or disclose diagnostics', async () => {
  for (const onWrite of [
    () => {
      throw new Error('private');
    },
    () => Response.redirect('https://example.org/'),
    () =>
      Response.json({
        data: { createCommitOnBranch: { commit: { oid: next } } },
        errors: [{ message: 'private' }],
      }),
  ]) {
    const { calls, transport } = github({ onWrite });
    const state = await read(transport);
    state.history.push(held);
    await assert.rejects(
      commit(transport, state),
      /^Error: Unconfirmed ledger update$/
    );
    assert.equal(state.head, seed);
    assert.equal(
      calls.filter(q => q.includes('createCommitOnBranch')).length,
      1
    );
    assert.deepEqual((await read(transport)).history, [held]);
  }
});
