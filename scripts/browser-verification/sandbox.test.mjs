import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const image = 'registry.example/groupi@sha256:' + 'a'.repeat(64);
const network = 'groupi-verification-test';

test('candidate execution uses a digest-pinned container with no worker state or credentials', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'groupi-sandbox-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const oldPath = process.env.PATH;
  const oldToken = process.env.GROUPI_DISPOSABLE_VERCEL_TOKEN;
  process.env.PATH = directory + ':' + oldPath;
  process.env.GROUPI_DISPOSABLE_VERCEL_TOKEN = 'trusted-only';
  t.after(() => {
    process.env.PATH = oldPath;
    if (oldToken === undefined)
      delete process.env.GROUPI_DISPOSABLE_VERCEL_TOKEN;
    else process.env.GROUPI_DISPOSABLE_VERCEL_TOKEN = oldToken;
  });
  writeFileSync(
    join(directory, 'docker'),
    `#!/bin/sh
      if [ "$1" = rm ]; then exit 0; fi
      test -z "\${GROUPI_DISPOSABLE_VERCEL_TOKEN:-}" || exit 9
      printf '%s\\n' "$@"
      cat`,
    { mode: 0o700 }
  );
  const archive = join(directory, 'candidate.tar');
  writeFileSync(archive, 'candidate source');
  const { runCandidate, sandboxConfig } = await import('./sandbox.mjs');
  const sandbox = sandboxConfig({ sandbox: { image, network } });
  const { result } = runCandidate({
    sandbox,
    archive,
    script: 'candidate command',
    env: { E2E_FIXTURE_KEY: 'disposable-only' },
    timeout: 5_000,
  });
  const args = (await result).split('\n');
  for (const flag of [
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges:true',
    '--log-driver=none',
    '--env=E2E_FIXTURE_KEY',
    '65534:65534',
    image,
    network,
    'candidate source',
  ])
    assert.ok(args.includes(flag), flag);
  assert.ok(
    !args.some(arg => /^--(?:mount|volume|privileged|pid|ipc)(?:=|$)/.test(arg))
  );
  assert.ok(!args.includes(archive));
  assert.ok(!args.includes('disposable-only'));
  assert.throws(() => sandboxConfig({}), /Pinned sandbox/);
  assert.throws(
    () => sandboxConfig({ sandbox: { image: 'groupi:latest', network } }),
    /Pinned sandbox/
  );
});
