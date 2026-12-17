import process from 'node:process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { text } from 'node:stream/consumers';
import { setTimeout as delay } from 'node:timers/promises';
import { spawn, spawnSync } from 'node:child_process';

const names = [
  'Test SDKs (22, 3.11)',
  'Test SDKs (24, 3.13)',
  'Test Browser History',
  'Quality Checks',
  'Test Builds',
  'Test Summary',
  ...[
    'Developer Portal',
    'Shared Package',
    'Convex Backend',
    'Web Package',
    'Mobile Package',
  ].flatMap(label => [22, 24].map(node => 'Test ' + label + ' (' + node + ')')),
];
function run(id, seconds) {
  return {
    id,
    event: 'pull_request',
    run_attempt: 1,
    conclusion: 'success',
    created_at: new Date(0),
    updated_at: new Date(seconds * 1000),
    jobs: names.map(name => ({
      name,
      conclusion: 'success',
      started_at: new Date(5000),
      completed_at: new Date(35000),
    })),
  };
}
function report(before, after) {
  const result = spawnSync(
    process.execPath,
    ['scripts/workflow/ci-baseline.mjs', '--json'],
    { input: JSON.stringify({ before, after }), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
test('uses queue-inclusive durations and sums concurrent runner time only for complete successful matrices', () => {
  const incomplete = run(3, 1);
  incomplete.jobs.pop();
  const data = report([run(1, 500), run(2, 600), incomplete]);
  assert.deepEqual(data.before.seconds, { count: 2, median: 550, p95: 600 });
  assert.equal(data.before.runnerMinutes.median, 8);
  assert.equal(data.comparable, false);
});
test('separates cancellations and retries from first diagnostic failure and requires 20 distinct runs per cohort', () => {
  const failed = run(110, 500);
  failed.conclusion = 'failure';
  failed.jobs[1].steps = [
    { name: 'Lint', conclusion: 'failure', completed_at: new Date(132000) },
  ];
  failed.jobs.find(job => job.name === 'Test Summary').steps = [
    {
      name: 'Check test results',
      conclusion: 'failure',
      completed_at: new Date(12000),
    },
  ];
  const sample = Array.from({ length: 20 }, (_, index) => run(index + 1, 530));
  const data = report(
    [
      ...sample,
      failed,
      { ...run(21, 20), conclusion: 'cancelled' },
      { ...run(22, 200), run_attempt: 2 },
    ],
    sample.map(item => run(item.id + 30, 400))
  );
  assert.equal(data.before.cancellations, 1);
  assert.equal(data.before.retries, 1);
  assert.deepEqual(data.before.firstFailures, [
    { id: 110, job: 'Test SDKs (24, 3.13)', step: 'Lint', seconds: 132 },
  ]);
  assert.equal(data.comparable, true);
  assert.equal(data.before.seconds.count, 20);
});
test('rejects duplicate evidence across cohorts', () => {
  const result = spawnSync(
    process.execPath,
    ['scripts/workflow/ci-baseline.mjs', '--json'],
    {
      input: JSON.stringify({ before: [run(1, 1)], after: [run(1, 1)] }),
      encoding: 'utf8',
    }
  );
  assert.equal(result.status, 3);
  assert.deepEqual(JSON.parse(result.stdout), {
    schemaVersion: 1,
    exitCode: 3,
    error: 'Invalid CI evidence',
  });
});

test('CI evidence waits for the rest of a delayed pipe before validating', async () => {
  const child = spawn(process.execPath, [
    'scripts/workflow/ci-baseline.mjs',
    '--json',
  ]);
  const done = Promise.all([
    once(child, 'close'),
    text(child.stdout),
    text(child.stderr),
  ]);
  child.stdin.write('{"before":');
  await delay(250);
  if (!child.stdin.destroyed)
    child.stdin.end(JSON.stringify([run(1, 500)]) + '}');
  const [[status], output, errors] = await done;
  assert.equal(status, 0, errors + output);
  assert.equal(JSON.parse(output).before.seconds.count, 1);
});

test('counts the full shadow matrix including its runner time and rejects substitutions', () => {
  const original = run(1, 500);
  const shadow = { ...original.jobs[0], name: 'Shadow selection' };
  const jobs = [...original.jobs, shadow];
  const data = report(
    [original],
    [
      { ...original, id: 2, jobs },
      { ...original, id: 3, jobs: [...jobs, shadow] },
      { ...original, id: 4, jobs: jobs.slice(1) },
      {
        ...original,
        id: 5,
        jobs: [...original.jobs, { ...shadow, conclusion: 'skipped' }],
      },
      {
        ...original,
        id: 6,
        jobs: [...original.jobs, { ...shadow, name: 'Unknown' }],
      },
      { ...original, id: 7, jobs: [...jobs.slice(1), shadow] },
    ]
  );
  assert.deepEqual(data.after.runIds, [2]);
  assert.equal(data.after.runnerMinutes.median, 8.5);
});
