import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { mergeSuiteReceipts } from './merge-suite-receipts.mjs';

const ids = ['a', 'b', 'c'].map(char => char.repeat(64));
const revision = 'a'.repeat(40);

function partitions() {
  return ids.map(id => ({
    full: ids,
    receipt: {
      mode: 'suite',
      browser: 'firefox',
      scenario: 'normal',
      revision,
      releaseEligible: false,
      status: 'passed',
      phase: 'browser',
      suiteExitCode: 0,
      isolated: true,
      discarded: true,
      captureVerified: true,
      fixtureRetired: true,
      inventory: {
        status: 'passed',
        expectedCases: [id],
        cases: { [id]: ['passed'] },
      },
    },
  }));
}

test('combines each selected case exactly once against the canonical inventory', () => {
  const report = mergeSuiteReceipts(partitions(), 'firefox', revision, 0);
  equal(report.status, 'passed');
  deepEqual(Object.keys(report.inventory.cases), ids);
  equal(report.discarded, true);
});

test('rejects overlaps, omissions, and disagreements about the full inventory', () => {
  const results = partitions();
  results[1].receipt.inventory = results[0].receipt.inventory;
  results[2].full = ids.slice(1);
  const report = mergeSuiteReceipts(results, 'firefox', revision, 1);
  equal(report.status, 'incomplete');
  deepEqual(report.inventory.expectedCases, ids);
});

test('retains cases from other partitions after a failure or interrupted stack', () => {
  const results = partitions();
  results[0].receipt.status = 'failed';
  results[0].receipt.inventory.cases[ids[0]] = ['failed'];
  results[0].receipt.suiteExitCode = 1;
  equal(mergeSuiteReceipts(results, 'firefox', revision, 1).status, 'failed');
  results[1].receipt = null;
  const report = mergeSuiteReceipts(results, 'firefox', revision, 130);
  equal(report.status, 'cancelled');
  equal(report.inventory.status, 'incomplete');
  equal(report.discarded, false);
  deepEqual(report.inventory.cases[ids[2]], ['passed']);
});

test('preserves a browser process failure even when all reported cases passed', () => {
  const results = partitions();
  results[0].receipt.status = 'application-failure';
  results[0].receipt.suiteExitCode = 2;
  const report = mergeSuiteReceipts(results, 'firefox', revision, 1);
  equal(report.status, 'application-failure');
  equal(report.phase, 'browser');
  equal(report.inventory.status, 'passed');
  equal(report.suiteExitCode, 2);
});

test('retains valid sibling cases when a partition receipt has malformed inventory', () => {
  const results = partitions();
  results[0].receipt.inventory.expectedCases = {};
  results[1].receipt.inventory.cases = [];
  const report = mergeSuiteReceipts(results, 'firefox', revision, 1);
  equal(report.status, 'incomplete');
  deepEqual(report.inventory.expectedCases, ids);
  deepEqual(report.inventory.cases, { [ids[2]]: ['passed'] });
});
