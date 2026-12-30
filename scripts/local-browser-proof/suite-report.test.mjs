import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountForSuite } from './suite-report.mjs';
import { validFailureDiagnostic } from './failure-diagnostic.mjs';

const first = 'a'.repeat(64);
const second = 'b'.repeat(64);

test('realtime feed failures admit only enumerated readiness phases', () => {
  const accepts = phase =>
    validFailureDiagnostic([first, 0, 'assertion', phase, 211], {
      [first]: ['failed'],
    });
  for (const state of [
    'redirected',
    'event-loading',
    'event-error',
    'absent',
    'loading',
    'error',
    'nonempty',
    'other',
    'unavailable',
  ]) {
    assert.equal(accepts('realtime-feed-' + state), true, state);
  }
  for (const value of [
    'private',
    'loading\nprivate',
    'https://private.invalid',
  ])
    assert.equal(accepts('realtime-feed-' + value), false);
});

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

test('preserves streamed attempts after Playwright exits before its final report', () => {
  const dir = mkdtempSync(join(tmpdir(), 'suite-report-'));
  try {
    const inventory = join(dir, 'expected');
    const output = join(dir, 'actual');
    writeFileSync(
      inventory,
      `GROUPI_SUITE_INVENTORY ${JSON.stringify([first, second])}\n`
    );
    const safeFailure = [
      first,
      0,
      'page-hydration-html-main',
      'shared-form',
      123,
      'event-forms-view',
    ];
    writeFileSync(
      output,
      [
        `GROUPI_SUITE_CASE ${JSON.stringify([first, 0, 'failed'])}`,
        `GROUPI_SUITE_FAILURE ${JSON.stringify(safeFailure.slice(0, -1).concat('/event/private-id'))}`,
        `GROUPI_SUITE_FAILURE ${JSON.stringify(safeFailure)}`,
        `GROUPI_SUITE_FAILURE ${JSON.stringify([second, 0, 'assertion', 'sensitive message', 3])}`,
      ].join('\n')
    );
    const report = JSON.parse(
      execFileSync(process.execPath, [
        fileURLToPath(new URL('./suite-report.mjs', import.meta.url)),
        inventory,
        output,
      ])
    );
    assert.equal(report.status, 'incomplete');
    assert.deepEqual(report.cases, { [first]: ['failed'] });
    assert.deepEqual(report.failures, [safeFailure]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('accepts fixed shell recovery categories and excludes unrecognized observations', () => {
  const outcomes = { [first]: ['failed'] };
  const attempt = [
    first,
    0,
    'page-hydration-html-dom-preserved',
    'shared-post',
    123,
    'event-post',
  ];
  assert.equal(validFailureDiagnostic(attempt, outcomes), true);
  attempt[2] = 'page-hydration-html-dom-private-node';
  assert.equal(validFailureDiagnostic(attempt, outcomes), false);
});

test('accepts only fixed React source sites on hydration failures', () => {
  const outcomes = { [first]: ['failed'] };
  const attempt = [
    first,
    0,
    'page-hydration-html-dom-replaced',
    'shared-post',
    123,
    'event-post',
    'host-element',
  ];
  assert.equal(validFailureDiagnostic(attempt, outcomes), true);
  attempt[6] = 'private source detail';
  assert.equal(validFailureDiagnostic(attempt, outcomes), false);
  attempt[6] = 'host-element';
  attempt[2] = 'page-react-minified';
  assert.equal(validFailureDiagnostic(attempt, outcomes), false);
});

test('preserves safe diagnostics for shared persistence feed revisits', () => {
  const outcomes = { [first]: ['failed'] };
  for (const [phase, route] of [
    ['shared-post-route', 'event-feed'],
    ['shared-post-editor', 'group-feed'],
    ['shared-post-title', 'event-feed'],
    ['shared-reopen-form-loading', 'event-feed'],
    ['shared-reopen-form-value', 'group-feed'],
    ['shared-revisit-event-feed', 'event-feed'],
    ['shared-revisit-group-feed', 'group-feed'],
  ]) {
    assert.equal(
      validFailureDiagnostic(
        [first, 0, 'page-runtime', phase, 123, route],
        outcomes
      ),
      true
    );
  }
});

test('preserves fixed Group loading and navigation abort diagnostics', () => {
  const outcomes = { [first]: ['failed'] };
  for (const phase of [
    'shared-group-member-feed-loading-form',
    'shared-group-member-feed-loading-list',
    'shared-group-member-feed-loading-poll',
    'shared-group-member-poll-loading',
  ]) {
    assert.equal(
      validFailureDiagnostic([first, 0, 'assertion', phase, 123], outcomes),
      true
    );
  }
  for (const category of ['page-navigation-abort', 'page-abort']) {
    assert.equal(
      validFailureDiagnostic(
        [first, 0, category, 'shared-group-manager-unload', 123, 'other'],
        outcomes
      ),
      true
    );
  }
});

test('preserves fixed page errors during the Event Post return', () => {
  const outcomes = { [first]: ['failed'] };
  for (const category of ['page-chunk-load', 'page-resize-observer']) {
    assert.equal(
      validFailureDiagnostic(
        [first, 0, category, 'shared-event-post-return', 123, 'event-post'],
        outcomes
      ),
      true
    );
  }
});

test('preserves a generic browser script error on Group content settings', () => {
  const outcomes = { [first]: ['failed'] };
  assert.equal(
    validFailureDiagnostic(
      [
        first,
        0,
        'page-script-error',
        'shared-group-cross-parent',
        123,
        'group-content-settings',
      ],
      outcomes
    ),
    true
  );
});

test('preserves fixed phases for account reload and sign-out verification', () => {
  for (const phase of [
    'account-reload',
    'account-signed-out-session',
    'account-return-to-sign-in',
  ]) {
    assert.equal(
      validFailureDiagnostic([first, 0, 'timeout', phase, 44], {
        [first]: ['timedOut'],
      }),
      true
    );
  }
});
