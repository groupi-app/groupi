import process from 'node:process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

function policy(...args) {
  const result = spawnSync(
    process.execPath,
    ['scripts/workflow/policy.mjs', '--json', ...args],
    { encoding: 'utf8' }
  );
  assert.ok(result.stdout, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.exitCode, result.status);
  return report;
}

test('ordinary validation resolves the checkout scripts', () => {
  assert.equal(policy('--command', 'pnpm check').decision, 'allow');
});

const examples = [
  ['pnpm verify:quick --target test --json', 'allow'],
  ['pnpm verify --suite=affected --task issue-533', 'allow'],
  [`pnpm verify --generated-for ${'a'.repeat(64)}`, 'allow'],
  ['pnpm verify:results --json --target=main', 'allow'],
  ['pnpm verify:quick --suite web', 'review'],
  ['pnpm verify --suite deploy', 'review'],
  ['pnpm verify:results --online', 'review'],
  ['pnpm verify:pr --inspect --json', 'allow'],
  ['pnpm verify:pr --kickoff --issue 533 --target test', 'allow'],
  ['pnpm verify:pr --online --pr 123', 'review'],
  ['pnpm verify:pr --inspect --online', 'review'],
  ['pnpm digest:preview --explain', 'allow'],
  ['pnpm digest:preview --send', 'review'],
  ['pnpm watch:plan --pr 533 --json', 'allow'],
  ['pnpm watch:status --pr=533', 'allow'],
  ['pnpm watch:plan --pr 0', 'review'],
  ['pnpm watch:status --pr 533 --online', 'review'],
  ['pnpm watch:observe --pr 533', 'review'],
  ['pnpm watch:pause', 'review'],
  ['pnpm watch:resume', 'review'],
  ['pnpm watch:pause --all', 'review'],
  ['pnpm watch:resume --pr 533', 'review'],
  ['pnpm handoff:show --task issue-533 --json', 'allow'],
  ['pnpm handoff:update --task issue-533', 'review'],
  ['pnpm runtime:status --json', 'allow'],
  ['pnpm runtime:status --start', 'review'],
  ["git commit -m 'fix(ci): update pnpm checks'", 'allow'],
  ['pnpm worktree:inventory --cached --json', 'allow'],
  ['pnpm worktree:inventory --online', 'review'],
  [`pnpm worktree:plan --id ${'a'.repeat(64)} --size --json`, 'allow'],
  [`pnpm worktree:plan --id ${'a'.repeat(64)} --online`, 'review'],
  ['pnpm worktree:plan --id invalid', 'review'],
  ['git grep pnpm', 'allow'],
  ["git grep '--open-files-in-pager=pnpm build'", 'review'],
  ["git grep 'pnpm build'", 'allow'],
  ["git commit -m 'fix: document pnpm checks'", 'allow'],
  ['git commit -m "fix: document pnpm checks"', 'allow'],
  ['git commit -m "fix: $(pnpm build)"', 'review'],
  ['git grep pnpm ; pnpm build', 'review'],
  ['git grep pnpm && pnpm build', 'runtime'],
  ['git grep pnpm & pnpm build', 'review'],
  ['pnpm doctor', 'review'],
  ['pnpm doctor --json', 'review'],
  ['pnpm run doctor', 'allow'],
  ['pnpm run doctor --web --json', 'allow'],
  ['pnpm run doctor --pr', 'allow'],
  ['pnpm run doctor --mobile --shared --backend --explain', 'allow'],
  ['pnpm run doctor --all --quiet', 'allow'],
  ['pnpm changeset:check --json', 'allow'],
  ['pnpm changeset:check --target test --explain', 'allow'],
  ['pnpm run doctor --online', 'review'],
  ['pnpm changeset:check --unknown', 'review'],
  ['pnpm run doctor --web && pnpm build', 'runtime'],
  ['pnpm test:run', 'allow'],
  ['pnpm --filter @groupi/web run test:run', 'allow'],
  ['pnpm lint:tokens', 'allow'],
  ['pnpm check && pnpm run "build:web"', 'runtime'],
  ["pnpm --filter '@groupi/web' run d'e'v", 'runtime'],
  ['pnpm exec next start', 'runtime'],
  ['pnpm convex:deploy', 'remote'],
  ['pnpm exec convex dev', 'remote'],
  ['pnpm publish', 'remote'],
  ['rex run -- pnpm build', 'review'],
  ['pnpm -C ../old check', 'review'],
  ['pnpm exec unknown', 'review'],
  ['pnpm "$TASK"', 'review'],
  ['sh -c "pnpm check"', 'review'],
  ['pnpm check; pnpm start', 'review'],
  ['npm install', 'prohibited'],
];

test('classifies inert commands and chains', () => {
  const mismatches = examples.filter(
    ([command, expected]) => policy('--command', command).decision !== expected
  );
  assert.deepEqual(mismatches, []);
});

function hook(command) {
  const run = spawnSync('python3', ['.codex/hooks/guard_bash.py'], {
    input: JSON.stringify({ tool_input: { cmd: command } }),
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  return (
    JSON.parse(run.stdout).hookSpecificOutput?.permissionDecision ?? 'allow'
  );
}
test('guard blocks unresolved or restricted commands and preserves commit rules', () => {
  for (const [command, expected] of examples) {
    assert.equal(
      hook(command),
      expected === 'allow' ? 'allow' : 'deny',
      command
    );
  }
  assert.equal(hook("git commit -m 'fix: Wrong'"), 'deny');
  assert.equal(hook("git commit -m 'fix: Wrong pnpm'"), 'deny');
  assert.equal(hook("git commit -m 'fix: correct typo'"), 'allow');
  assert.equal(hook('git status'), 'allow');
});

test('parity detects documentation drift and nested changes in an older checkout', t => {
  assert.equal(policy().exitCode, 0);
  const dir = mkdtempSync('.policy-test-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(dir + '/.agents/rules', { recursive: true });
  mkdirSync(dir + '/packages/web', { recursive: true });
  mkdirSync(dir + '/docs/agents', { recursive: true });
  for (const f of [
    '.agents/rules/scripts.md',
    '.agents/rules/command-policy.json',
    'AGENTS.md',
    'docs/agents/workflow.md',
    'package.json',
    'packages/web/package.json',
    'turbo.json',
  ]) {
    copyFileSync(f, dir + '/' + f);
  }
  const run = (...args) =>
    JSON.parse(
      spawnSync(
        process.execPath,
        [process.cwd() + '/scripts/workflow/policy.mjs', '--json', ...args],
        { cwd: dir, encoding: 'utf8' }
      ).stdout
    );
  assert.equal(run().exitCode, 0);
  const doc = dir + '/.agents/rules/scripts.md';
  writeFileSync(
    doc,
    readFileSync(doc, 'utf8').replace('`pnpm check`', '`pnpm unknown`')
  );
  assert.equal(run().exitCode, 1);
  const manifest = dir + '/packages/web/package.json';
  const web = JSON.parse(readFileSync(manifest));
  web.scripts.lint = 'pnpm run preview';
  writeFileSync(manifest, JSON.stringify(web));
  assert.equal(run('--command', 'pnpm check').decision, 'runtime');
  web.scripts.lint = 'pnpm lint';
  writeFileSync(manifest, JSON.stringify(web));
  assert.equal(run('--command', 'pnpm check').decision, 'review');
});

test('published examples agree with the native guard', () => {
  for (const { id, expected } of policy().checks.filter(
    check => check.expected
  )) {
    assert.equal(hook(id), expected === 'allow' ? 'allow' : 'deny', id);
  }
});

test('unsupported workspaces and generated shell commands need review', () => {
  assert.equal(
    policy('--command', 'pnpm --filter missing exec vitest run').decision,
    'review'
  );
  assert.equal(hook('eval "$TASK"'), 'deny');
  assert.equal(hook('rex run -- unknown-wrapper'), 'deny');
});

test('doctor remains available without a manager install and errors are structured', () => {
  assert.equal(hook('pnpm run doctor --json'), 'allow');
  assert.equal(policy('--command', 'pnpm run doctor --json').stage, 'policy');
  assert.deepEqual(policy('--command', 'pnpm unknown').openGates, ['command']);
});
