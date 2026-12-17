import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync('.github/workflows/test.yml', 'utf8');

test('only another update to the same PR supersedes verification', () => {
  const group = workflow.match(/^ {2}group: (.+)$/m)?.[1];
  assert.ok(group);
  assert.match(
    workflow,
    /^ {2}cancel-in-progress: \$\{\{ github.event_name == 'pull_request' \}\}$/m
  );
  const key = (id, pr, workflowName = 'suite', repository = 'repo') =>
    group
      .replaceAll('${{ github.repository }}', repository)
      .replaceAll('${{ github.workflow }}', workflowName)
      .replaceAll('${{ github.event_name }}', pr ? 'pull_request' : 'push')
      .replaceAll(
        '${{ github.event.number || github.run_id }}',
        String(pr || id)
      );
  const runs = [
    key(1, 5),
    key(2, 5),
    key(3, 6),
    key(4, 5, 'other'),
    key(5),
    key(6),
    key(7, 5, 'suite', 'fork'),
  ];
  assert.equal(runs[0], runs[1]);
  assert.equal(new Set(runs).size, 6);
});

test('nine independent groups feed a strict summary and quality runs portable fixtures', () => {
  const jobs = workflow
    .split('\njobs:\n')[1]
    .split(/^ {2}(?=[\w-]+:$)/m)
    .filter(Boolean);
  const summary = jobs.pop();
  const plan = jobs.shift();
  assert.match(plan, /^plan:/);
  for (const job of [plan, summary]) {
    assert.match(job, /contents: read/);
    assert.match(job, /ref: .*github.event.pull_request.base.sha/);
    assert.match(job, /persist-credentials: false/);
    assert.match(job, /trusted\/scripts\/workflow\/ci-shadow.mjs/);
    assert.match(job, /bootstrap-/);
  }
  assert.match(summary, / {8}plan,/);
  assert.match(summary, /needs.plan.result/);
  assert.match(summary, /toJSON\(needs\)/);
  assert.equal(jobs.length, 9);
  for (const job of jobs) {
    assert.doesNotMatch(job, /^ {4}(?:needs|if):/m);
    const name = job.split(':')[0];
    assert.ok(summary.includes('        ' + name + ','));
    assert.ok(summary.includes('needs.' + name + '.result }}" != "success"'));
  }
  assert.match(summary, /name: Test Summary/);
  assert.match(summary, /if: always\(\)/);
  assert.ok(
    jobs
      .find(job => job.startsWith('quality-checks:'))
      .includes('node --test scripts/workflow/*.test.mjs')
  );
});

test('a base without a checker is unavailable for parity and blocks enforcement', () => {
  const workflow = readFileSync(
    '.github/workflows/changeset-check.yml',
    'utf8'
  );
  assert.match(
    workflow,
    /if \[ ! -f .*changeset-check.mjs \]; then\s+echo 'status=unavailable'.*\s+if .*enforce.*exit 2/
  );
  assert.match(workflow, /\*:unavailable\).*warning/);
});
