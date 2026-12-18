import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { URL } from 'node:url';
import { validExpected } from './merge-suite-receipts.mjs';

// Exercise the same shell arguments and Playwright reporter as the hosted
// runner. Discovery alone needs no browser, server, credentials or Docker.
function discover(partition) {
  const output = execFileSync(
    'bash',
    [
      '-c',
      `set -eo pipefail
     mode=suite
     partition=$1
     source ../../scripts/local-browser-proof/suite-selection.sh
     node node_modules/@playwright/test/cli.js test \\
       --config e2e/isolated-suite/playwright.config.ts --project=firefox \\
       --list "\${suite_options[@]}" -- "\${suite_filter[@]}"`,
      'discover',
      partition,
    ],
    { cwd: new URL('../../packages/web/', import.meta.url), encoding: 'utf8' }
  );
  const marker = 'GROUPI_SUITE_INVENTORY ';
  const inventories = output
    .split('\n')
    .filter(line => line.startsWith(marker));
  assert.equal(inventories.length, 1);
  const cases = JSON.parse(inventories[0].slice(marker.length));
  assert.ok(validExpected(cases), partition);
  return cases;
}

test('Firefox viewport selections cover the serial shared-content inventory exactly once', () => {
  const serial = discover('shared');
  const combined = [
    ...discover('shared-desktop'),
    ...discover('shared-narrow'),
  ];
  assert.deepEqual(combined.sort(), serial.sort());
});
