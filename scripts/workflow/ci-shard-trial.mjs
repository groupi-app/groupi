import assert from 'node:assert/strict';
import { execFileSync, execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir, availableParallelism } from 'node:os';
import { join, relative } from 'node:path';
import console from 'node:console';
import process from 'node:process';
import { promisify } from 'node:util';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../../', import.meta.url));
const read = path => JSON.parse(readFileSync(path, 'utf8'));

async function trial(pkg, dir) {
  assert(['web', 'convex'].includes(pkg));
  const cwd = join(root, pkg === 'web' ? 'packages/web' : 'convex');
  const vitest = join(cwd, 'node_modules/.bin/vitest');
  const web = pkg === 'web';
  const report = id => join(dir, pkg + id + '.json');
  const cov = id => join(dir, pkg + id + '-coverage');
  const blobs = join(dir, 'blobs');
  async function execute(id, args) {
    const t = performance.now();
    await run(
      vitest,
      [
        'run',
        ...(web
          ? ['--coverage', '--coverage.reportsDirectory=' + cov(id)]
          : []),
        ...args,
        '--reporter=json',
        '--outputFile.json=' + report(id),
      ],
      { cwd, maxBuffer: 16 * 1024 * 1024 }
    );
    return Math.round(performance.now() - t);
  }
  const fullMs = await execute('', []);
  const full = read(report(''));
  assert(full.success);
  const weights = Object.fromEntries(
    full.testResults.map(f => [
      relative(cwd, f.name),
      Math.max(1, f.endTime - f.startTime),
    ])
  );
  const { shards } = JSON.parse(
    execFileSync(
      process.execPath,
      [join(root, 'scripts/workflow/ci-benchmark.mjs'), '--json'],
      { input: JSON.stringify({ weights }) }
    )
  );
  for (const shard of shards)
    assert(shard.files.every(file => !file.startsWith('-')));
  if (web) mkdirSync(blobs);
  const start = performance.now();
  const completed = await Promise.allSettled(
    shards.map(({ files }, i) =>
      execute(i, [
        ...files,
        ...(web
          ? [
              '--maxWorkers=' +
                Math.max(1, Math.floor(availableParallelism() / 2)),
              '--reporter=blob',
              '--outputFile.blob=' + join(blobs, i + '.json'),
              '--coverage.reporter=json',
              // Only the merged report has a global denominator. Keep configured floors
              // on both the full run and the merge.
              ...['lines', 'statements', 'functions', 'branches'].map(
                key => '--coverage.thresholds.' + key + '=0'
              ),
            ]
          : []),
      ])
    )
  );
  const shardMs = completed.map(result => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
  const mergeMs = web
    ? await execute('merged', ['--mergeReports=' + blobs])
    : 0;
  const trialMs = Math.round(performance.now() - start);
  const reports = shards.map((_, i) => read(report(i)));
  const metrics = {
    pkg,
    files: full.testResults.length,
    passed: full.numPassedTests,
    fullMs,
    shardMs,
    mergeMs,
    trialMs,
  };
  try {
    verify(full, reports, web ? read(report('merged')) : undefined);
    if (web)
      verifyCoverage(
        read(join(cov(''), 'coverage-final.json')),
        read(join(cov('merged'), 'coverage-final.json'))
      );
  } catch (error) {
    console.error(JSON.stringify({ ...metrics, parity: false }));
    throw error;
  }
  return { ...metrics, parity: true };
}

function inventory(files) {
  assert(files.length > 0);
  return files
    .map(f => {
      assert.equal(f.status, 'passed');
      const assertions = f.assertionResults
        .map(a => JSON.stringify([a.fullName, a.status]))
        .sort();
      return JSON.stringify([f.name, assertions]);
    })
    .sort();
}

export function verify(full, reports, merged) {
  assert.equal(reports.length, 2);
  for (const report of [full, ...reports, ...(merged ? [merged] : [])]) {
    assert.equal(report.success, true);
    assert.equal(report.numFailedTests, 0);
    assert(report.numPassedTests > 0);
  }
  const expected = inventory(full.testResults);
  assert.deepEqual(
    inventory(reports.flatMap(r => r.testResults)),
    expected,
    'Shard inventories differ'
  );
  if (merged)
    assert.deepEqual(
      inventory(merged.testResults),
      expected,
      'Merged inventory differs'
    );
}

function hits(file) {
  const output = [];
  for (const [key, map] of [
    ['f', 'fnMap'],
    ['s', 'statementMap'],
    ['b', 'branchMap'],
  ]) {
    assert.deepEqual(Object.keys(file[key]), Object.keys(file[map]));
    for (const [id, count] of Object.entries(file[key])) {
      assert([count].flat().every(n => Number.isFinite(n) && n >= 0));
      output.push(
        JSON.stringify([key, file[map][id], [count].flat().map(n => n > 0)])
      );
    }
  }
  return output.sort();
}

export function verifyCoverage(control, trial) {
  const files = Object.keys(control);
  assert(files.length > 0);
  assert.deepEqual(
    Object.keys(trial).sort(),
    files.sort(),
    'Coverage file set differs'
  );
  for (const file of files)
    assert.deepEqual(
      hits(control[file]),
      hits(trial[file]),
      'Coverage differs in ' + file
    );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const dir = mkdtempSync(join(tmpdir(), 'groupi-shards-'));
  try {
    console.log(JSON.stringify(await trial(process.argv[2], dir)));
  } catch (error) {
    console.error(
      (error.code === 'ERR_ASSERTION'
        ? error.message.split('\n')[0]
        : 'Vitest execution failed') +
        '. Inspect local reports in ' +
        dir
    );
    process.exitCode = 1;
  }
  if (!process.exitCode) rmSync(dir, { recursive: true, force: true });
}
