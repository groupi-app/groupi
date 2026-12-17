import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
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
  Object.assign(value, { exitCode: 1, backendExitCode: 0, suiteExitCode: 0 });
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
  assert.equal(
    classifyReceipt(
      { ...value, suiteExitCode: 1 },
      { ...expected, policy, now }
    ).status,
    'investigate'
  );
  assert.equal(
    classifyReceipt({ ...value, suiteExitCode: 'secret' }, expected).status,
    'unsafe'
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

test('accepts the real runner receipt when the disposable build fails', () => {
  const directory = mkdtempSync(join(tmpdir(), 'runner-receipt-'));
  try {
    const bin = join(directory, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'uname'), '#!/bin/sh\necho Linux\n', {
      mode: 0o700,
    });
    writeFileSync(
      join(bin, 'docker'),
      '#!/bin/sh\ncase "$1" in build) exit 42;; inspect) exit 1;; esac\n',
      { mode: 0o700 }
    );
    const path = join(directory, 'receipt.json');
    const result = spawnSync(
      'bash',
      ['scripts/local-browser-proof/run.sh', 'chromium', 'normal', 'suite'],
      {
        cwd: fileURLToPath(new URL('../../', import.meta.url)),
        env: {
          ...process.env,
          PATH: bin + ':' + process.env.PATH,
          PROOF_RECEIPT: path,
          PROOF_REVISION: '',
          GITHUB_SHA: '',
        },
        encoding: 'utf8',
      }
    );
    assert.equal(result.status, 42, result.stderr);
    const emitted = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(emitted.exitCode, 42);
    assert.equal(emitted.backendExitCode, null);
    assert.equal(emitted.suiteExitCode, null);
    assert.equal(
      classifyReceipt(emitted, {
        browser: 'chromium',
        revision: emitted.revision,
      }).status,
      'investigate'
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('recurring candidate artifacts produce a read-only advisory summary', () => {
  const directory = mkdtempSync(join(tmpdir(), 'advisory-flakes-'));
  try {
    const archivedReceipt = join(directory, 'groupi-browser.json');
    const zip = join(directory, 'receipt.zip');
    writeFileSync(
      archivedReceipt,
      JSON.stringify(receipt(['failed', 'passed']))
    );
    assert.equal(spawnSync('zip', ['-j', zip, archivedReceipt]).status, 0);
    const calls = join(directory, 'calls');
    writeFileSync(
      join(directory, 'gh'),
      `#!${process.execPath}
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_CALLS, JSON.stringify(args) + '\\n');
if (args[0] !== 'api') process.exit(23);
const route = args.at(-1);
const repo = 'groupi-app/groupi';
const revision = '${revision}';
if (route.endsWith('.yml')) console.log(JSON.stringify({id: 5}));
else if (route.includes('/runs?')) {
  console.log(JSON.stringify([{workflow_runs: [10, 11].map(id => ({
    id, workflow_id: 5, event: 'push', head_branch: 'test',
    head_repository: {full_name: repo}, head_sha: revision,
    created_at: new Date(Date.now() - (20 - id) * 1000).toISOString(), status: 'completed'
  }))}]));
} else if (route.includes('/artifacts?')) {
  console.log(JSON.stringify([{artifacts: [{name: 'isolated-browser-chromium-1', id: 7}]}]));
} else if (route.endsWith('/7/zip')) {
  process.stdout.write(readFileSync(process.env.FAKE_ZIP));
} else process.exit(24);
`,
      { mode: 0o700 }
    );
    const summary = join(directory, 'summary');
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('./report-flakes.mjs', import.meta.url))],
      {
        env: {
          ...process.env,
          PATH: directory + ':' + process.env.PATH,
          FAKE_ZIP: zip,
          FAKE_CALLS: calls,
          GITHUB_STEP_SUMMARY: summary,
        },
        encoding: 'utf8',
      }
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(summary, 'utf8'), /Advisory browser flakes/);
    assert.match(readFileSync(summary, 'utf8'), /run 10.*run 11/);
    const requests = readFileSync(calls, 'utf8')
      .trim()
      .split('\n')
      .map(line => JSON.parse(line));
    assert.ok(
      requests.every(
        args => args[0] === 'api' && !args.some(arg => arg.includes('/issues'))
      )
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
