import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { appendEvidence } from './trusted-evidence-proof.mjs';

test('a Git checkpoint restores a durable manifest independently of artifacts', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'groupi-evidence-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-q');

  const manifest = JSON.stringify({
    browsers: ['chromium'],
    cleanup: 'confirmed',
  });
  const manifestDigest = createHash('sha256').update(manifest).digest('hex');
  const records = appendEvidence([], {
    repositoryId: 123,
    workflowId: 88,
    runId: 456,
    runAttempt: 1,
    source: 'a'.repeat(40),
    policy: 'b'.repeat(40),
    tests: 'c'.repeat(40),
    observedAt: '2026-12-15T12:00:00Z',
    manifestDigest,
  });
  mkdirSync(join(cwd, 'manifests'));
  writeFileSync(join(cwd, 'ledger.json'), JSON.stringify(records));
  const manifestPath = join(cwd, 'manifests', `${manifestDigest}.json`);
  writeFileSync(manifestPath, manifest);
  git('add', '.');
  const tree = git('write-tree');
  const commit = git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit-tree',
    tree,
    '-m',
    'Evidence checkpoint'
  );
  const read = (objectId, checkpoint) =>
    execFileSync(
      process.execPath,
      [
        new URL('./read-trusted-evidence.mjs', import.meta.url).pathname,
        objectId,
        checkpoint,
      ],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );

  // The reader recovers committed data even when the working copy is damaged.
  writeFileSync(manifestPath, '{}');
  assert.equal(JSON.parse(read(commit, records[0].digest)).records.length, 1);
  assert.throws(() => read(commit, 'e'.repeat(64)), /trusted checkpoint/);
  assert.throws(() => read('HEAD', records[0].digest), /immutable commit/);

  git('add', '.');
  const changed = git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit-tree',
    git('write-tree'),
    '-p',
    commit,
    '-m',
    'Invalid manifest'
  );
  assert.throws(
    () => read(changed, records[0].digest),
    /Manifest digest mismatch/
  );
});
