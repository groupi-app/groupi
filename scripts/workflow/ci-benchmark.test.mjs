import process from 'node:process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

function report(data, status = 0) {
  const result = spawnSync(
    process.execPath,
    ['scripts/workflow/ci-benchmark.mjs', '--json'],
    { input: JSON.stringify(data), encoding: 'utf8' }
  );
  assert.equal(result.status, status, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.exitCode, status);
  return output;
}

test('balances web files by observed duration with no duplicates', () => {
  const weights = { 'a.test.ts': 3, 'b.test.ts': 7, 'c.test.tsx': 10 };
  assert.deepEqual(report({ weights }).shards, [
    { files: ['c.test.tsx'], weight: 10 },
    { files: ['b.test.ts', 'a.test.ts'], weight: 10 },
  ]);
});

const sha = 'a'.repeat(64);
function run(id, sharded = false) {
  const jobs = [
    'Test SDKs (22, 3.11)',
    'Test SDKs (24, 3.13)',
    'Test Browser History',
    'Quality Checks',
    'Test Builds',
    'Test Summary',
    ...[22, 24].flatMap(node => [
      ...[
        'Developer Portal',
        'Shared Package',
        'Convex Backend',
        'Web Package',
        'Mobile Package',
      ].map(label => 'Test ' + label + ' (' + node + ')'),
      ...(sharded
        ? [1, 2].map(index => 'Web shard ' + index + ' (' + node + ')')
        : []),
    ]),
  ].map(name => ({
    name,
    conclusion: 'success',
    started_at: new Date(0),
    completed_at: new Date(60000),
  }));
  const web = [22, 24].map(node => ({
    node,
    mergedCoverage: sha,
    thresholdsPassed: true,
    upload: node === 22 ? 'web-coverage' : null,
    parts: (sharded
      ? [['a.test.ts'], ['b.test.tsx']]
      : [['a.test.ts', 'b.test.tsx']]
    ).map((files, i) => ({ index: i + 1, files, coverage: sha })),
  }));
  return {
    id,
    head_sha: sha.slice(0, 40),
    event: 'pull_request',
    run_attempt: 1,
    conclusion: 'success',
    created_at: new Date(0),
    updated_at: new Date(120000),
    jobs,
    web,
  };
}
function trial() {
  return {
    experiment: 'web-shards',
    changeClass: 'web',
    pairs: [{ before: run(1), after: run(2, true) }],
  };
}
test('counts shard jobs and merge time independently of wall clock', () => {
  const result = report(trial());
  assert.equal(result.before.runnerMinutes.median, 16);
  assert.equal(result.after.runnerMinutes.median, 20);
  assert.equal(result.after.seconds.p95, 120);
  assert.equal(result.comparable, false);
});

test('rejects incomplete or unequal results on either runtime and hides raw evidence', () => {
  for (const invalidate of [
    a => a.jobs.pop(),
    a => a.web.pop(),
    a => a.web[1].parts.pop(),
    a => a.web[1].parts[1].files.push('a.test.ts'),
    a => (a.web[0].parts[0].files = ['unexpected.test.ts']),
    a => delete a.web[1].parts[0].coverage,
    a => (a.web[1].mergedCoverage = 'b'.repeat(64)),
    a => (a.web[0].thresholdsPassed = false),
    a => (a.web[0].upload = null),
    a => (a.head_sha = 'c'.repeat(40)),
    a => (a.conclusion = 'cancelled'),
    a => (a.run_attempt = 2),
    a => (a.id = 1),
  ]) {
    const data = trial();
    invalidate(data.pairs[0].after);
    assert.equal(report(data, 3).error, 'Invalid benchmark evidence');
  }
});

function cacheTrial(experiment = 'browser') {
  const identity = {
    platform: 'linux-x64',
    trust: 'fork-17',
    tools: sha,
    lock: sha,
    config: sha,
    inputs: sha,
    outputs: sha,
    epoch: 1,
    task: experiment === 'browser' ? 'chromium' : 'typecheck',
    node: '24.2.0',
  };
  const pairs = ['cold', 'warm'].map((phase, index) => ({
    before: run(index * 2 + 1),
    after: run(index * 2 + 2),
    cache: {
      identity,
      result: sha,
      phase,
      hit: phase === 'warm',
      baselineSeconds: 20,
      trialSeconds: index ? 5 : 25,
    },
  }));
  return { experiment, changeClass: 'web', pairs };
}
test('reports browser install versus restore and isolates cold and warm cohorts', () => {
  const result = report(cacheTrial());
  assert.equal(result.cold.after.cacheHitRate, 0);
  assert.equal(result.warm.after.cacheHitRate, 1);
  assert.equal(result.warm.before.taskSeconds.median, 20);
  assert.equal(result.warm.after.taskSeconds.p95, 5);
  assert.equal(result.comparable, false);
});

test('separates trust boundaries and invalidates suspect entries by epoch', () => {
  const data = cacheTrial('turbo');
  const { keys } = report(data);
  assert.equal(keys.length, 1);
  data.pairs[0].cache.identity.epoch++;
  assert.notDeepEqual(report(data).keys, keys);
  data.pairs[1].cache.identity = {
    ...data.pairs[1].cache.identity,
    trust: 'main',
  };
  report(data, 3);
});
test('rejects incomplete identity, unexpected state, mismatched outputs and cold hits', () => {
  for (const invalidate of [
    c => delete c.identity.lock,
    c => (c.identity.cookies = 'private'),
    c => (c.hit = true),
    c => (c.trialSeconds = -1),
    c => (c.result = 'c'.repeat(64)),
  ]) {
    const data = cacheTrial();
    invalidate(data.pairs[0].cache);
    report(data, 3);
  }
});

test('keeps experiments separate and rejects ambiguous paths', () => {
  const data = trial();
  data.pairs[0].cache = cacheTrial().pairs[0].cache;
  report(data, 3);
  report({ weights: { '../a.test.ts': 5, 'a.test.ts': 6 } }, 3);
});
