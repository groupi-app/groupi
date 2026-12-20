import console from 'node:console';
import process from 'node:process';
import { createHash } from 'node:crypto';
import { matrix, summarize, stats } from './ci-metrics.mjs';
import assert from 'node:assert/strict';
import { text } from 'node:stream/consumers';

function checkFile(file) {
  assert.match(file, /^[^/\\]+(?:\/[^/\\]+)*\.test\.tsx?$/);
  assert(![...file].some(char => char.charCodeAt(0) < 32));
  assert(!file.split('/').some(segment => segment === '.' || segment === '..'));
}

function plan(weights) {
  const shards = Array.from({ length: 2 }, () => ({ files: [], weight: 0 }));
  const files = Object.entries(weights).sort((a, b) => b[1] - a[1]);
  assert(files.length >= 2);
  for (const [file, weight] of files) {
    checkFile(file);
    assert(Number.isFinite(weight) && weight > 0);
    const shard = shards[0].weight <= shards[1].weight ? shards[0] : shards[1];
    shard.files.push(file);
    shard.weight += weight;
  }
  return { shards };
}

try {
  const input = JSON.parse(await text(process.stdin));
  const data = input.weights ? plan(input.weights) : compare(input);
  console.log(JSON.stringify({ schemaVersion: 1, exitCode: 0, ...data }));
} catch {
  process.exitCode = 3;
  console.log(
    JSON.stringify({
      schemaVersion: 1,
      exitCode: 3,
      error: 'Invalid benchmark evidence',
    })
  );
}

function webEvidence(web, count) {
  assert.equal(web.length, 2);
  return [22, 24].map(node => {
    const { parts, mergedCoverage, thresholdsPassed, upload } = web.find(
      row => row.node === node
    );
    assert.equal(parts.length, count);
    assert.match(mergedCoverage, /^[a-f0-9]{64}$/);
    assert.equal(thresholdsPassed, true);
    assert.equal(upload, node === 22 ? 'web-coverage' : null);
    const files = parts.flatMap((part, i) => {
      assert.equal(part.index, i + 1);
      assert.match(part.coverage, /^[a-f0-9]{64}$/);
      assert(Array.isArray(part.files) && part.files.length);
      for (const file of part.files) checkFile(file);
      return part.files;
    });
    assert.equal(new Set(files).size, files.length);
    return { files: files.sort(), mergedCoverage };
  });
}

function compare({ experiment, pairs, changeClass }) {
  assert.match(changeClass, /^[a-z-]{1,40}$/);
  assert(pairs.length);
  const ids = new Set();
  for (const { before, after } of pairs) {
    for (const run of [before, after]) {
      assert(Number.isSafeInteger(run.id) && run.id > 0 && !ids.has(run.id));
      ids.add(run.id);
    }
    assert.match(before.head_sha, /^[0-9a-f]{40}$/);
    assert.equal(after.head_sha, before.head_sha);
    assert.deepEqual(
      webEvidence(before.web, 1),
      webEvidence(after.web, experiment === 'web-shards' ? 2 : 1)
    );
  }

  if (experiment === 'web-shards') {
    assert(pairs.every(pair => !Object.hasOwn(pair, 'cache')));
    const expected = new Set(matrix);
    for (const node of [22, 24]) {
      for (const index of [1, 2])
        expected.add('Web shard ' + index + ' (' + node + ')');
    }
    return { experiment, changeClass, ...cohort(pairs, expected) };
  }
  assert(['browser', 'turbo'].includes(experiment));
  const keys = new Set();
  for (const { cache } of pairs) {
    const { identity, phase, hit, result, baselineSeconds, trialSeconds } =
      cache;
    const {
      platform,
      trust,
      node,
      task,
      epoch,
      tools,
      lock,
      config,
      inputs,
      outputs,
    } = identity;
    const scope = { platform, trust, node, task, epoch, tools, lock, config };
    const canonical = { ...scope, inputs, outputs };
    assert.deepEqual(identity, canonical);
    assert.deepEqual(cache, {
      identity,
      phase,
      hit,
      result,
      baselineSeconds,
      trialSeconds,
    });
    for (const field of Object.keys(scope))
      assert.equal(scope[field], pairs[0].cache.identity[field]);
    for (const digest of [tools, lock, config, inputs, outputs])
      assert.match(digest, /^[a-f0-9]{64}$/);
    assert.equal(result, outputs);
    for (const label of [platform, trust, task])
      assert.match(label, /^[a-zA-Z0-9_.-]{1,80}$/);
    assert.match(node, /^(22|24)\.\d+\.\d+$/);
    if (experiment === 'browser') {
      assert.equal(task, 'chromium');
      assert(node.startsWith('24.'));
    }
    assert(Number.isSafeInteger(epoch) && epoch > 0);
    assert(typeof hit === 'boolean' && (phase === 'warm' || !hit));
    for (const value of [baselineSeconds, trialSeconds])
      assert(Number.isFinite(value) && value >= 0);
    keys.add(
      createHash('sha256')
        .update(JSON.stringify([experiment, canonical]))
        .digest('hex')
    );
  }
  const cold = cacheStats(pairs.filter(p => p.cache.phase === 'cold'));
  const warm = cacheStats(pairs.filter(p => p.cache.phase === 'warm'));
  assert.equal(
    cold.before.seconds.count + warm.before.seconds.count,
    pairs.length
  );
  return {
    experiment,
    changeClass,
    keys: [...keys],
    cold,
    warm,
    comparable: cold.comparable && warm.comparable,
  };
}

function cacheStats(pairs) {
  assert(pairs.length);
  const result = cohort(pairs, matrix);
  result.before.taskSeconds = stats(pairs.map(p => p.cache.baselineSeconds));
  result.after.taskSeconds = stats(pairs.map(p => p.cache.trialSeconds));
  result.after.cacheHitRate =
    pairs.filter(p => p.cache.hit).length / pairs.length;
  return result;
}

function cohort(pairs, expected) {
  const before = summarize(pairs.map(pair => pair.before));
  const after = summarize(
    pairs.map(pair => pair.after),
    expected
  );
  assert.equal(before.seconds.count, pairs.length);
  assert.equal(after.seconds.count, pairs.length);
  return { before, after, comparable: pairs.length >= 20 };
}
