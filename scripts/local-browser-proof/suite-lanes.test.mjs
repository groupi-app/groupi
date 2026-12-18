import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { classifyReceipt } from '../browser-verification/diagnostics.mjs';
import { combine, pack } from './suite-lanes.mjs';

const browser = 'chromium',
  revision = 'a'.repeat(40);
const parts = ['shared', 'permissions', 'accessibility', 'auth', 'events'];
const full = parts.map((_, i) => String(i).repeat(64));
function data(t) {
  const scratch = mkdtempSync(join(tmpdir(), 'groupi-lanes-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  for (const [i, part] of parts.entries()) {
    const id = full[i];
    writeFileSync(
      join(scratch, part + '.inventory'),
      'GROUPI_SUITE_INVENTORY ' + JSON.stringify(full)
    );
    writeFileSync(
      join(scratch, part + '.json'),
      JSON.stringify({
        browser,
        revision,
        status: 'passed',
        mode: 'suite',
        phase: 'browser',
        scenario: 'normal',
        diagnosticOnly: false,
        attempt: 'groupi-proof-' + id.slice(0, 20),
        injected: false,
        isolated: true,
        captureVerified: true,
        fixtureRetired: true,
        discarded: true,
        releaseEligible: false,
        elapsedSeconds: 12,
        startupSeconds: 2,
        preparationSeconds: 1,
        diskAvailableKiB: 1024,
        exitCode: 0,
        backendExitCode: null,
        suiteExitCode: 0,
        inventory: {
          status: 'passed',
          expectedCases: [id],
          cases: { [id]: ['passed'] },
        },
      })
    );
  }
  return Object.fromEntries(
    ['sensitive', 'auth_accessibility', 'events'].map(key => [
      key,
      pack(scratch, key, browser, revision, 0),
    ])
  );
}
const status = inputs => {
  const receipt = combine(inputs, browser, revision);
  return classifyReceipt(receipt, {
    browser,
    revision,
    exitCode: receipt.exitCode === 0,
  }).status;
};
function change(inputs, fn) {
  const value = JSON.parse(inputs.sensitive);
  fn(value.results[1], value);
  return { ...inputs, sensitive: JSON.stringify(value) };
}

test('parallel browser partitions preserve every case and all five stack receipts', t => {
  const inputs = data(t);
  assert.equal(status(inputs), 'passed');
  const merged = combine(inputs, browser, revision);
  assert.deepEqual(merged.inventory.expectedCases, full);
  assert.equal(merged.elapsedSeconds, 60);
  assert.equal(merged.preparationSeconds, 5);
});

test('rejects missing, swapped, oversized, unsafe, stale or replayed browser outputs', t => {
  const inputs = data(t);
  for (const sensitive of [
    undefined,
    '[]',
    'x'.repeat(60001),
    inputs.auth_accessibility,
  ])
    assert.throws(() => status({ ...inputs, sensitive }));
  for (const fn of [
    item => (item.receipt.revision = 'b'.repeat(40)),
    item => (item.receipt.browser = 'firefox'),
    item => (item.receipt.injected = true),
    item => (item.receipt.diagnosticOnly = true),
    item => (item.receipt.extra = 'unexpected'),
    (item, value) => (item.receipt.attempt = value.results[0].receipt.attempt),
    (_, value) => value.results.pop(),
  ])
    assert.throws(() => status(change(inputs, fn)));
});

test('a failed partition, duplicate case, altered discovery or missed safety check blocks a clean report', t => {
  const inputs = data(t);
  for (const fn of [
    item => item.full.pop(),
    item => (item.receipt.exitCode = 1),
    item => (item.receipt.suiteExitCode = 1),
    item => (item.receipt.isolated = false),
    item => (item.receipt.discarded = false),
    item => (item.receipt.captureVerified = false),
    item => (item.receipt.fixtureRetired = false),
    item => (item.receipt.inventory.cases[full[1]] = ['failed', 'passed']),
    (item, value) =>
      (item.receipt.inventory = value.results[0].receipt.inventory),
    (_, value) => (value.code = 1),
  ])
    assert.notEqual(status(change(inputs, fn)), 'passed');
});
