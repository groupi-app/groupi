import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stagingVercelRouting } from './staging-vercel-routing.mjs';

const teamId = 'team_example';
const projectId = 'prj_example';
const alias = 'test.groupi.gg';
const binding = { projectId, alias, backendId: 'zany-rooster-824' };
const domain = { name: alias, projectId, verified: true, gitBranch: null };
const route = {
  alias,
  projectId,
  deploymentId: 'dpl_one',
  deployment: { id: 'dpl_one' },
};

function setup(overrides = {}) {
  const calls = [];
  const replies = [domain, route, domain, route];
  const provider = stagingVercelRouting({
    teamId,
    projectId,
    token: 'synthetic',
    fetcher: async (url, options) => {
      calls.push({ url, options });
      const body = replies.shift();
      return { status: 200, redirected: false, json: async () => body };
    },
    verifyWriterPolicy: async proof => {
      calls.push(proof);
      return true;
    },
    ...overrides,
  });
  return { ...provider, calls, replies };
}

test('brackets independent writer proof with scoped domain and alias reads', async () => {
  const { verifyExclusiveWriters, calls } = setup();
  assert.equal(await verifyExclusiveWriters(binding), true);
  assert.deepEqual(calls.splice(2, 1), [
    { ...binding, teamId, deploymentId: route.deploymentId },
  ]);
  const urls = [
    `https://api.vercel.com/v9/projects/${projectId}/domains/${alias}?teamId=${teamId}`,
    `https://api.vercel.com/v4/aliases/${alias}?teamId=${teamId}`,
  ];
  assert.deepEqual(
    calls.map(call => call.url),
    [...urls, ...urls]
  );
  for (const { options } of calls) {
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers.Authorization, 'Bearer synthetic');
  }
});

test('rejects automatic branch routing and changes during verification', async () => {
  for (const change of [
    { gitBranch: 'test' },
    { gitBranch: 'main' },
    { customEnvironmentId: 'env_other' },
    { verified: false },
    { redirect: 'other.example' },
    { name: 'other.example' },
    { projectId: 'prj_other' },
  ]) {
    for (const index of [0, 2]) {
      const check = setup();
      check.replies[index] = { ...domain, ...change };
      assert.equal(await check.verifyExclusiveWriters(binding), false);
      if (!index) assert.equal(check.calls.length, 1);
    }
  }
  const check = setup();
  check.replies[3] = {
    ...route,
    deploymentId: 'dpl_two',
    deployment: { id: 'dpl_two' },
  };
  assert.equal(await check.verifyExclusiveWriters(binding), false);
});

test('refuses unrelated targets before sending credentials', async () => {
  const check = setup();
  for (const change of [
    { projectId: 'prj_other' },
    { alias: 'www.groupi.gg' },
    { backendId: 'other' },
  ])
    assert.equal(
      await check.verifyExclusiveWriters({ ...binding, ...change }),
      false
    );
  assert.deepEqual(check.calls, []);
  assert.throws(() => setup({ teamId: 'team_one&slug=other' }));
  assert.throws(() => setup({ projectId: 'prj_one/../other' }));
});

test('a domain without a branch never proves writer exclusivity by itself', async () => {
  for (const verifyWriterPolicy of [undefined, () => false, () => 'true']) {
    const check = setup({ verifyWriterPolicy });
    assert.equal(await check.verifyExclusiveWriters(binding), false);
  }
});

test('alias reads reject stale, redirected and mismatched records', async () => {
  for (const change of [
    { deletedAt: 1 },
    { redirect: 'other.example' },
    { projectId: 'prj_other' },
    { alias: 'other.example' },
    { deployment: null },
    { deploymentId: 'dpl_two' },
  ]) {
    const check = setup();
    check.replies[0] = { ...route, ...change };
    await assert.rejects(check.readAlias(binding), /alias unavailable/);
  }
});

test('transport failures fail closed without disclosing provider details', async () => {
  for (const fetcher of [
    async () => ({ status: 403, json: async () => route }),
    async () => ({ status: 200, redirected: true, json: async () => route }),
    async () => {
      throw new Error('synthetic sensitive detail');
    },
  ]) {
    const check = setup({ fetcher });
    await assert.rejects(check.readAlias(binding), {
      message: 'Shared TEST alias unavailable',
    });
    assert.equal(await check.verifyExclusiveWriters(binding), false);
  }
});
