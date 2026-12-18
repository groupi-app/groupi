import test from 'node:test';
import assert from 'node:assert/strict';
import { verify, verifyCoverage } from './ci-shard-trial.mjs';

function report(...names) {
  return {
    success: true,
    numFailedTests: 0,
    numPassedTests: names.length,
    testResults: names.map(name => ({
      name,
      status: 'passed',
      assertionResults: [{ fullName: 'first', status: 'passed' }],
    })),
  };
}

test('accepts disjoint shards in either order and requires matching merged results', () => {
  const full = report('a', 'b');
  const split = [report('b'), report('a')];
  verify(full, split, full);
  verify(full, split);
  assert.throws(() => verify(full, split, report('a')));
  assert.throws(() => verify(full, [report('a'), report('a')]));
  split[0].testResults[0].assertionResults[0].status = 'skipped';
  assert.throws(() => verify(full, split));
});

test('a lost assertion or a failed run cannot be a valid comparison', () => {
  const full = report('a', 'b');
  const split = [report('a'), report('b')];
  assert.throws(() => verify({ ...full, success: false }, split));
  split[0].testResults[0].assertionResults = [];
  assert.throws(() => verify(full, split));
});

test('compares source locations and branch hits, allowing nonzero count differences', () => {
  function coverage(hits, line = 2) {
    return {
      file: {
        f: {},
        s: {},
        fnMap: {},
        statementMap: {},
        b: { 0: hits },
        branchMap: { 0: { line } },
      },
    };
  }
  const original = coverage([2, 0]);
  verifyCoverage(original, coverage([1, 0]));
  assert.throws(() => verifyCoverage(original, coverage([0, 1])));
  assert.throws(() => verifyCoverage(original, coverage([2, 0], 3)));
  assert.throws(() => verifyCoverage(original, {}));
});
