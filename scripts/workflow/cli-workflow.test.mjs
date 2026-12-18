import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync('.github/workflows/cli.yml', 'utf8');

test('CLI requests both macOS runners first and preserves six independent release checks', () => {
  assert.match(workflow, /runs-on: \$\{\{ matrix\.os \}\}/);
  assert.match(workflow, /fail-fast: false/);
  assert.match(workflow, /os: \[macos-latest, windows-latest, ubuntu-latest\]/);
  assert.match(workflow, /node-version: \[22, 24\]/);
  assert.doesNotMatch(workflow, /max-parallel:|exclude:|continue-on-error:/);
  for (const step of [
    'Verify unavailable Linux credential store',
    'Verify Linux Secret Service storage',
    'Verify native credential storage',
    'Type check CLI',
    'Lint CLI',
    'Test CLI commands',
    'Verify installed package',
  ])
    assert.ok(workflow.includes('- name: ' + step), step);
});

test('CLI includes the installed-package REST test workspace and isolates the filtered store', () => {
  assert.match(
    workflow,
    /pnpm --filter groupi --filter @groupi\/cli\.\.\. --filter @groupi\/convex\.\.\. install --frozen-lockfile/
  );
  assert.match(
    workflow,
    /cache-dependency-path: \|\s+pnpm-lock\.yaml\s+packages\/cli\/package\.json/
  );
  assert.match(workflow, /run: pnpm --filter @groupi\/cli test:run/);
  assert.match(workflow, /run: pnpm --filter @groupi\/cli test:package/);
});
