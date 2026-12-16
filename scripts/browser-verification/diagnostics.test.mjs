import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyReceipt } from './diagnostics.mjs';

const caseId = 'c'.repeat(64);
const revision = 'a'.repeat(40);
const expected = { browser: 'chromium', revision };
function receipt(attempts) {
  return {
    ...expected,
    status: 'flaky',
    mode: 'suite',
    phase: 'browser',
    scenario: 'normal',
    diagnosticOnly: false,
    attempt: 'groupi-proof-1234567890abcdef1234',
    injected: false,
    isolated: true,
    captureVerified: true,
    fixtureRetired: true,
    discarded: true,
    releaseEligible: false,
    elapsedSeconds: 2,
    startupSeconds: 1,
    preparationSeconds: 0,
    diskAvailableKiB: 1024,
    inventory: {
      status: 'flaky',
      expectedCases: [caseId],
      cases: { [caseId]: attempts },
    },
  };
}

test('a recovered test keeps its first failure and is classified as flaky', () => {
  const result = classifyReceipt(receipt(['failed', 'passed']), expected);
  assert.equal(result.status, 'flaky');
  assert.deepEqual(result.findings, [
    { caseId, kind: 'flake', signature: 'failed' },
  ]);
});

test('keeps a product failure visible when the runner stops before finishing', () => {
  const value = receipt(['failed', 'interrupted']);
  value.status = 'cancelled';
  value.fixtureRetired = false;
  value.inventory.expectedCases.push('e'.repeat(64));
  const result = classifyReceipt(value, expected);
  assert.equal(result.status, 'safety-failure');
  assert.deepEqual(result.findings, [
    { caseId, kind: 'product', signature: 'failed' },
  ]);
});

test('withholds a receipt with unsafe content instead of returning it to the caller', () => {
  const value = receipt(['failed', 'passed']);
  value.inventory.details = { login: 'https://example.com/auth?token=secret' };
  assert.deepEqual(classifyReceipt(value, expected), {
    status: 'unsafe',
    findings: [],
  });
});

test('only a confirmed runner incident is eligible for an infrastructure retry', () => {
  const value = receipt([]);
  Object.assign(value, {
    status: 'runner-unavailable',
    phase: 'runner-probe',
    isolated: false,
    fixtureRetired: false,
    captureVerified: false,
  });
  value.inventory = { status: 'incomplete', expectedCases: [], cases: {} };
  assert.equal(classifyReceipt(value, expected).status, 'investigate');
  assert.equal(
    classifyReceipt(value, { ...expected, runnerUnavailable: true }).status,
    'infrastructure'
  );
});

test('requires an active owner exception and never excuses a safety case', () => {
  const value = receipt(['skipped']);
  value.status = 'failed';
  value.inventory.status = 'failed';
  const exception = {
    caseId,
    browser: 'chromium',
    issue: 521,
    owner: 'TheiaSurette',
    category: 'product',
    reason: 'Intermittent keyboard input',
    alternativeCoverage: 'Chromium integration scenario',
    approvedAt: '2026-12-12T00:00:00Z',
    expiresAt: '2026-12-20T00:00:00Z',
  };
  const policy = {
    exceptions: [exception],
    productCases: [caseId],
    safetyCases: [],
  };
  const now = new Date('2026-12-15T00:00:00Z');
  assert.equal(
    classifyReceipt(value, { ...expected, policy, now }).status,
    'passed-with-exceptions'
  );
  for (const invalidPolicy of [
    { ...policy, safetyCases: [caseId] },
    { ...policy, exceptions: [{ ...exception, owner: 'example' }] },
    {
      ...policy,
      exceptions: [{ ...exception, expiresAt: '2026-12-14T00:00:00Z' }],
    },
    {
      ...policy,
      exceptions: [{ ...exception, expiresAt: '2026-12-31T00:00:00Z' }],
    },
  ])
    assert.equal(
      classifyReceipt(value, { ...expected, policy: invalidPolicy, now })
        .status,
      'unexpected-skip'
    );
});

test('publishes only safe diagnostics and selects retention from the outcome', () => {
  const directory = mkdtempSync(join(tmpdir(), 'publish-diagnostics-'));
  try {
    const raw = join(directory, 'raw.json');
    const published = join(directory, 'safe.json');
    const output = join(directory, 'output');
    const summary = join(directory, 'summary');
    const env = {
      ...process.env,
      BROWSER: 'chromium',
      PROOF_REVISION: revision,
      PROOF_RECEIPT: raw,
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: summary,
      RUN_OUTCOME: 'success',
    };
    function publish(value, expectedExit) {
      rmSync(published, { force: true });
      writeFileSync(output, '');
      writeFileSync(summary, '');
      writeFileSync(raw, JSON.stringify(value));
      const result = spawnSync(
        process.execPath,
        [
          fileURLToPath(new URL('./publish-diagnostics.mjs', import.meta.url)),
          published,
        ],
        { env, encoding: 'utf8' }
      );
      assert.equal(result.status, expectedExit, result.stderr);
      return readFileSync(output, 'utf8');
    }
    const clean = receipt(['passed']);
    clean.status = clean.inventory.status = 'passed';
    assert.match(publish(clean, 0), /safe=true\nretention=7\nstatus=passed/);
    assert.ok(existsSync(published));
    assert.match(
      publish(receipt(['failed', 'passed']), 1),
      /safe=true\nretention=14\nstatus=flaky/
    );
    assert.match(readFileSync(summary, 'utf8'), /Flaky executions: 1\/1/);
    const unsafe = { ...clean, rawTrace: 'do-not-publish-token' };
    assert.match(publish(unsafe, 1), /safe=false\nretention=14\nstatus=unsafe/);
    assert.ok(!existsSync(published));
    assert.doesNotMatch(readFileSync(summary, 'utf8'), /do-not-publish-token/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
