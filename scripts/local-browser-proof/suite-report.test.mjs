import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountForSuite } from './suite-report.mjs';

const first = 'a'.repeat(64);
const second = 'b'.repeat(64);

test('requires every selected-source case and separates flaky passes from clean passes', () => {
  assert.equal(
    accountForSuite([first, second], { [first]: ['passed'] }).status,
    'incomplete'
  );
  assert.equal(
    accountForSuite([first], { [first]: ['failed', 'passed'] }).status,
    'flaky'
  );
  assert.equal(
    accountForSuite([first], { [first]: ['skipped'] }).status,
    'failed'
  );
  assert.equal(
    accountForSuite([first], { [first]: ['passed'] }).status,
    'passed'
  );
  assert.equal(
    accountForSuite([first], { [first]: ['passed'], [second]: ['passed'] })
      .status,
    'incomplete'
  );
});

test('withholds unsafe diagnostics and preserves failures in incomplete runs', () => {
  const report = accountForSuite([first, second], {
    [first]: ['failed'],
    'sensitive identifier': ['sensitive error'],
  });
  assert.equal(report.status, 'incomplete');
  assert.deepEqual(report.cases, { [first]: ['failed'] });
});
