import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync('.github/workflows/cli.yml', 'utf8');

const action = readFileSync('.github/actions/cli-check/action.yml', 'utf8');

test('one macOS runner checks both versions, even after a Node 22 failure', () => {
  const mac = workflow.split('  macos:\n')[1].split('\n  cli:\n')[0];
  assert.match(mac, /runs-on: macos-latest/);
  assert.doesNotMatch(mac, /matrix:/);
  const [, node22, checkout, node24] = mac.split('\n      - name: ');
  const verify = 'uses: ./.github/actions/cli-check';
  assert.ok(node22.includes(verify));
  assert.ok(node22.includes("node-version: '22'"));
  assert.ok(checkout.includes('id: checkout24'));
  assert.ok(
    checkout.includes("!cancelled() && steps.pnpm.outcome == 'success'")
  );
  assert.ok(checkout.includes('uses: actions/checkout@v6'));
  assert.ok(checkout.includes('clean: true'));
  assert.ok(
    node24.includes("!cancelled() && steps.checkout24.outcome == 'success'")
  );
  assert.ok(node24.includes(verify));
  assert.ok(node24.includes("node-version: '24'"));
  assert.doesNotMatch(workflow + action, /continue-on-error:/);
});

test('Linux and Windows retain independent jobs for each Node version', () => {
  assert.match(workflow, /runs-on: \$\{\{ matrix\.os \}\}/);
  assert.match(workflow, /fail-fast: false/);
  assert.match(workflow, /os: \[windows-latest, ubuntu-latest\]/);
  assert.match(workflow, /node-version: \[22, 24\]/);
  assert.doesNotMatch(workflow, /max-parallel:|exclude:|continue-on-error:/);
  assert.ok(workflow.includes('node-version: ${{ matrix.node-version }}'));
});

test('Windows retains PowerShell for CLI checks including terminal rendering', () => {
  const steps = action.split('    - name: ').slice(1);
  const shared = steps.filter(
    step => step.includes('run: ') && !step.includes("if: runner.os == 'Linux'")
  );
  assert.ok(shared.some(step => step.includes('test:run')));
  for (const step of shared) {
    assert.ok(
      step.includes("shell: ${{ runner.os == 'Windows' && 'pwsh' || 'bash' }}"),
      step.split('\n')[0]
    );
  }
});

test('all platforms use the same CLI checks', () => {
  assert.ok(action.includes('node-version: ${{ inputs.node-version }}'));
  for (const step of [
    'Verify unavailable Linux credential store',
    'Verify Linux Secret Service storage',
    'Verify native credential storage',
    'Type check CLI',
    'Lint CLI',
    'Test CLI commands',
    'Verify installed package',
  ])
    assert.ok(action.includes('- name: ' + step), step);
});

test('CLI includes the installed-package REST test workspace and isolates the filtered store', () => {
  assert.match(
    action,
    /pnpm --filter groupi --filter @groupi\/cli\.\.\. --filter @groupi\/convex\.\.\. install --frozen-lockfile/
  );
  assert.match(
    action,
    /cache-dependency-path: \|\s+pnpm-lock\.yaml\s+packages\/cli\/package\.json/
  );
  assert.match(action, /run: pnpm --filter @groupi\/cli test:run/);
  assert.match(action, /run: pnpm --filter @groupi\/cli test:package/);
});
