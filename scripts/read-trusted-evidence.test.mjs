import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { URL } from 'node:url';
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
  const restored = JSON.parse(read(commit, records[0].digest));
  assert.equal(restored.records.length, 1);
  assert.deepEqual(restored.manifests[manifestDigest], JSON.parse(manifest));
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

test('protected report checks the independent attempt list and historical policy', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'groupi-history-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-q');
  const attempt = {
    runId: 12,
    runAttempt: 1,
    generation: 2,
    kind: 'staging',
    revision: 'd'.repeat(40),
    tree: 'a'.repeat(40),
  };
  const config = {
    repositoryId: 645521167,
    workflowId: 88,
    policy: 'b'.repeat(40),
    tests: 'c'.repeat(40),
    exceptions: { exceptions: [], productCases: [], safetyCases: [] },
    currentRevision: attempt.revision,
    operationalSince: '2026-12-15T12:00:00Z',
    expectedAttempts: [attempt],
  };
  const observedAt = '2026-12-15T12:01:00Z';
  const bytes = JSON.stringify({
    ...attempt,
    observedAt,
    exceptions: config.exceptions,
  });
  const manifestDigest = createHash('sha256').update(bytes).digest('hex');
  const records = appendEvidence([], {
    repositoryId: config.repositoryId,
    workflowId: config.workflowId,
    runId: attempt.runId,
    runAttempt: attempt.runAttempt,
    source: attempt.tree,
    policy: config.policy,
    tests: config.tests,
    observedAt,
    manifestDigest,
  });
  mkdirSync(join(cwd, 'manifests'));
  writeFileSync(join(cwd, 'ledger.json'), JSON.stringify(records));
  writeFileSync(join(cwd, 'manifests', manifestDigest + '.json'), bytes);
  git('add', '.');
  const commit = git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit-tree',
    git('write-tree'),
    '-m',
    'Checkpoint'
  );
  function read(overrides) {
    writeFileSync(
      join(cwd, 'config.json'),
      JSON.stringify({ ...config, ...overrides })
    );
    return JSON.parse(
      execFileSync(
        process.execPath,
        [
          new URL('./report-staging-qualification.mjs', import.meta.url)
            .pathname,
          'protected',
          'config.json',
          commit,
          records[0].digest,
        ],
        { cwd, encoding: 'utf8', stdio: 'pipe' }
      )
    );
  }
  assert.equal(read({}).count, 0);
  for (const expectedAttempts of [
    undefined,
    [],
    [attempt, attempt],
    [attempt, { ...attempt, runAttempt: 2 }],
    [{ ...attempt, revision: 'e'.repeat(40) }],
    [{ ...attempt, kind: 'scheduled' }],
    [{ ...attempt, generation: 3 }],
  ])
    assert.throws(() => read({ expectedAttempts }), /Unable to validate/);
  assert.throws(
    () => read({ exceptions: { ...config.exceptions, productCases: ['x'] } }),
    /Unable to validate/
  );
});
