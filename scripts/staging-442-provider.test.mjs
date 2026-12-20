import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fixture, expansion } from './staging-442-fixtures.mjs';
import { target } from './staging-442-review.mjs';
import { protectedExpansion, priorWeb } from './staging-442-provider.mjs';
import { stagingFileLedger } from './staging-rollout-adapter.mjs';
import pins from './staging-442-jobs.json' with { type: 'json' };

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'groupi-ledger-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const f = fixture();
  const pages = new Map();
  for (const run of f.runs) {
    const pin = pins[run.workflow_id];
    Object.assign(run, { id: pin.run, run_attempt: 1 });
    const jobs = Object.entries(pin.jobs).map(([name, conclusion]) => ({
      name,
      conclusion,
      run_id: pin.run,
      run_attempt: 1,
      status: 'completed',
      head_sha: target.head,
    }));
    pages.set('actions/runs/' + pin.run + '/jobs?per_page=100', {
      jobs,
      total_count: jobs.length,
    });
  }
  const facts = {
    target: { ...target },
    priorWeb: { ...priorWeb },
    reviewId: 'a'.repeat(64),
    protectedSource: true,
    independentApproval: true,
    canonicalCodegen: true,
    isolatedArtifact: true,
    restoreVerified: true,
    exclusiveWriters: true,
    observedAt: 99,
    release: expansion(),
  };
  facts.release.priorWebDeploymentId = priorWeb.deploymentId;
  facts.release.recoveryDeadline = 700000;
  facts.release.recoveryPoint.retainedUntil = 800000;
  const branch = { protected: true, commit: { sha: target.base } };
  const calls = [];
  const web = { ...priorWeb };
  const options = {
    ledger: stagingFileLedger(dir),
    now: () => 100,
    read: path =>
      path === 'branches/test' ? branch : (pages.get(path) ?? f.read(path)),
    fetcher: url =>
      url.startsWith('https://test.groupi.gg/')
        ? globalThis.Response.json(web)
        : f.fetcher(url),
    exchange: async (op, id) => {
      calls.push(op);
      if (op === 'inspect') return facts;
      assert.equal(id, facts.reviewId);
      Object.assign(f.backend, {
        commit: target.head,
        fingerprint: target.tree,
      });
      return {
        status: 'expanded',
        reviewId: id,
        ...f.backend,
        aliasDeploymentId: web.deploymentId,
      };
    },
  };
  return {
    ...f,
    options,
    facts,
    calls,
    web,
    branch,
    jobs: pages.values().next().value.jobs,
  };
}

test('verifies backend separately with unchanged alias and single-use claim', async t => {
  const f = await setup(t);
  assert.deepEqual(await protectedExpansion(f.options), {
    status: 'backend-verified',
    revision: target.head,
  });
  assert.deepEqual(f.calls, ['inspect', 'expand']);
  assert.equal(await f.options.ledger.claim(target.head), false);
});

test('drift, skipped jobs, replayed runs and missing recovery authority prevent writes', async t => {
  for (const change of [
    f => (f.branch.protected = false),
    f => (f.pr.head.sha = target.base),
    f => (f.web.commit = target.head),
    f => (f.backend.deploymentId = 'production'),
    f => f.runs[0].run_attempt++,
    f => (f.jobs[0].conclusion = 'skipped'),
    f => (f.jobs[0] = f.jobs[1]),
    f => (f.facts.independentApproval = false),
    f => (f.facts.restoreVerified = false),
    f => (f.facts.observedAt = -40000),
    f => (f.facts.release.quota.availableBytes = 0),
    f => (f.facts.release.priorWebDeploymentId = 'other'),
    f => (f.facts.release.recoveryDeadline = 599999),
    f =>
      (f.options.exchange = () => {
        f.branch.protected = false;
        return f.facts;
      }),
    f => (f.facts.target.tree = target.priorTree),
    f => (f.facts.priorWeb.projectId = 'other'),
    f => (f.facts.reviewId = null),
    f =>
      (f.options.exchange = () => {
        throw new Error('private');
      }),
  ]) {
    const f = await setup(t);
    change(f);
    assert.deepEqual(await protectedExpansion(f.options), {
      status: 'blocked',
    });
    assert.ok(!f.calls.includes('expand'));
    await f.options.ledger.withExclusiveRollout(async () => ({
      status: 'released',
    }));
  }
});

test('duplicate claim, timeout, mismatched receipt or post-write drift retains lease', async t => {
  for (const mode of [
    'duplicate',
    'timeout',
    'receipt',
    'branch',
    'backend',
    'web',
    'expiry',
  ]) {
    const f = await setup(t);
    const exchange = f.options.exchange;
    if (mode === 'duplicate') await f.options.ledger.claim(target.head);
    if (mode === 'expiry') {
      let time = 70;
      f.options.now = () => (time += 30);
    }
    f.options.exchange = async (op, id) => {
      const result = await exchange(op, id);
      if (op === 'expand') {
        if (mode === 'timeout') throw new Error('private');
        if (mode === 'receipt') result.reviewId = 'b'.repeat(64);
        if (mode === 'branch') f.branch.commit.sha = target.head;
        if (mode === 'backend') f.backend.commit = target.prior;
        if (mode === 'web') f.web.commit = target.head;
      }
      return result;
    };
    assert.deepEqual(await protectedExpansion(f.options), {
      status: 'owner-review',
    });
    assert.equal(
      f.calls.includes('expand'),
      !['duplicate', 'expiry'].includes(mode)
    );
    await assert.rejects(protectedExpansion(f.options), /lease held/);
  }
});
