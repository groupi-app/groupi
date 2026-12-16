import assert from 'node:assert/strict';
import test from 'node:test';
import { flakeActions } from './flake-history.mjs';

const browser = 'chromium';
const caseId = 'a'.repeat(64);
const signature = 'failed';
const status = 'flaky';
const finding = { caseId, signature, kind: 'flake' };
const now = Date.parse('2026-12-15T00:00:00Z');
const day = 86400_000;
const run = (runId, daysAgo, result) => ({
  runId,
  timestamp: now - daysAgo * day,
  browser,
  result,
});
const flake = (runId, daysAgo) =>
  run(runId, daysAgo, {
    status,
    complete: true,
    safetyVerified: true,
    findings: [finding],
  });
const issue = { number: 55, browser, caseId, signature, closed: false };

test('only distinct recent runs open one issue for the same case, browser and failure', () => {
  assert.deepEqual(
    flakeActions([flake(1, 1), flake(1, 2), flake(2, 8)], [], now),
    []
  );
  assert.deepEqual(flakeActions([flake(1, 1), flake(2, 2)], [], now), [
    { action: 'open', browser, caseId, signature, runIds: [2, 1] },
  ]);
  assert.deepEqual(flakeActions([flake(1, 1), flake(2, 2)], [issue], now), []);
});

test('ten clean executions close a tracked issue and interruptions cannot count', () => {
  const clean = Array.from({ length: 10 }, (_, index) =>
    run(index + 2, index / 2, {
      status: 'passed',
      complete: true,
      safetyVerified: true,
      cases: { [caseId]: ['passed'] },
    })
  );
  assert.deepEqual(
    flakeActions([flake(1, 6), ...clean.slice(1)], [issue], now),
    []
  );
  assert.deepEqual(flakeActions([flake(1, 6), ...clean], [issue], now), [
    { action: 'close', number: 55 },
  ]);
  assert.deepEqual(
    flakeActions(
      [flake(1, 6), ...clean, run(99, 2.25, undefined)],
      [issue],
      now
    ),
    []
  );
});

test('continues a persisted clean streak after earlier artifacts expire', () => {
  const statefulIssue = {
    ...issue,
    progress: { runId: 20, timestamp: now - 8 * day, clean: 9 },
  };
  const observation = run(21, 1, {
    status: 'passed',
    complete: true,
    safetyVerified: true,
    cases: { [caseId]: ['passed'] },
  });
  assert.deepEqual(flakeActions([observation], [statefulIssue], now), [
    { action: 'close', number: 55 },
  ]);
});

test('inconclusive complete inventories cannot finish a clean streak', () => {
  const statefulIssue = {
    ...issue,
    openedAt: now - 10 * day,
    progress: { runId: 20, timestamp: now - day, clean: 9 },
  };
  for (const status of [
    'investigate',
    'safety-failure',
    'infrastructure',
    'failed',
    'timed_out',
  ]) {
    const observation = run(21, 0, {
      status,
      complete: true,
      safetyVerified: true,
      cases: { [caseId]: ['passed'] },
    });
    assert.deepEqual(flakeActions([observation], [statefulIssue], now), [
      {
        action: 'progress',
        number: 55,
        clean: 0,
        timestamp: now,
        runId: 21,
      },
    ]);
  }
});

test('a timed-out workflow cannot close an issue with an earlier passing receipt', () => {
  const statefulIssue = {
    ...issue,
    openedAt: now - 10 * day,
    progress: { runId: 20, timestamp: now - day, clean: 9 },
  };
  const observation = {
    ...run(21, 0, {
      status: 'passed',
      complete: true,
      safetyVerified: true,
      cases: { [caseId]: ['passed'] },
    }),
    interrupted: true,
  };
  assert.deepEqual(flakeActions([observation], [statefulIssue], now), [
    { action: 'progress', number: 55, clean: 0, timestamp: now, runId: 21 },
  ]);
});
