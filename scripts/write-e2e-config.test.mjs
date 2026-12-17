import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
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
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const writer = fileURLToPath(
  new URL('./write-e2e-config.mjs', import.meta.url)
);
const output = 'packages/web/public/.well-known/e2e-config.json';
const generated = 'packages/web/lib/_generated-changelog.ts';

for (const scenario of [
  'clean',
  'dirty',
  'wrong revision',
  'unexpected output',
  'failed build',
]) {
  test(`staging metadata after a ${scenario} build`, t => {
    const cwd = mkdtempSync(join(tmpdir(), 'groupi-staging-writer-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const git = (...args) =>
      execFileSync('git', args, {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    git('init');
    mkdirSync(join(cwd, 'packages/web/lib'), { recursive: true });
    writeFileSync(join(cwd, generated), 'checked-in output');
    writeFileSync(join(cwd, 'input'), 'checked-in input');
    git('add', '.');
    git(
      '-c',
      'user.name=Groupi Tests',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '-m',
      'fixture'
    );
    const sha = git('rev-parse', 'HEAD');
    const tree = git('rev-parse', 'HEAD^{tree}');

    if (scenario === 'dirty')
      writeFileSync(join(cwd, generated), 'dirty before build');

    const bin = mkdtempSync(join(tmpdir(), 'groupi-staging-bin-'));
    t.after(() => rmSync(bin, { recursive: true, force: true }));
    const marker = join(bin, 'called');
    writeFileSync(
      join(bin, 'pnpm'),
      `#!${process.execPath}
const fs = require('node:fs');
fs.writeFileSync(${JSON.stringify(marker)}, 'called');
fs.writeFileSync(${JSON.stringify(generated)}, 'regenerated output');
if (${scenario === 'unexpected output'}) fs.writeFileSync('input', 'changed input');
process.exit(${scenario === 'failed build' ? 1 : 0});
`,
      { mode: 0o755 }
    );

    const result = spawnSync(process.execPath, [writer, '--build-staging'], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        VERCEL_ENV: 'preview',
        VERCEL_PROJECT_ID: 'prj_test',
        VERCEL_DEPLOYMENT_ID: 'dpl_test',
        VERCEL_GIT_COMMIT_REF: 'test',
        VERCEL_GIT_COMMIT_SHA:
          scenario === 'wrong revision' ? '0'.repeat(40) : sha,
      },
    });

    assert.equal(
      existsSync(marker),
      !['dirty', 'wrong revision'].includes(scenario)
    );
    if (scenario === 'clean') {
      assert.equal(result.status, 0, result.stderr);
      const metadata = JSON.parse(readFileSync(join(cwd, output), 'utf8'));
      assert.equal(metadata.commit, sha);
      assert.equal(metadata.fingerprint, tree);
      assert.equal(metadata.projectId, 'prj_test');
      assert.equal(metadata.deploymentId, 'dpl_test');
    } else {
      assert.equal(result.status, 1, result.stderr);
      assert.equal(existsSync(join(cwd, output)), false);
    }
  });
}
