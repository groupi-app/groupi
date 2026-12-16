import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { decidePromotion, recordEmergency } from './promotion.mjs';

const now = Date.parse('2026-12-15T12:00:00Z');
const tree = 'a'.repeat(40);
const clean = (id, kind = 'staging') => ({
  id: String(id),
  kind,
  revision: id.toString(16).padStart(40, '0'),
  sourceTree: tree,
  status: 'clean',
  cleanup: { status: 'confirmed', confirmedAt: now, evidenceId: 'receipt' },
  environment: 'verified',
  isolation: true,
  browsers: ['chromium', 'firefox', 'webkit'].map(browser => ({
    browser,
    status: 'clean',
    cases: [{ status: 'expected', attempts: ['passed'] }],
  })),
});
const ten = Array.from({ length: 10 }, (_, index) => clean(index + 1));
const evaluate = (history, anchor, candidateTree = tree, at = now) =>
  decidePromotion({ history, anchor, tree: candidateTree, now: at }).status;

test('observe nine, pause for infrastructure, and explicitly activate at ten', () => {
  const nine = ten.slice(0, 9);
  const outage = { ...clean(30), status: 'infrastructure' };
  assert.equal(evaluate(nine, ''), 'observation');
  assert.equal(evaluate(nine, '9'), 'activation-unqualified');
  assert.equal(evaluate([...nine, outage, ten[9]], '10'), 'verified');
  assert.equal(evaluate([...ten, outage], '10'), 'staging-unresolved');
});

test('staging fixture failures and flaky candidate results require fresh evidence', () => {
  const failure = { ...clean(20), status: 'cleanup-failed' };
  assert.equal(
    evaluate([...ten.slice(0, 9), failure, ten[9]], '10'),
    'activation-unqualified'
  );
  const flaky = { ...clean(21, 'candidate'), status: 'flaky' };
  assert.equal(evaluate([...ten, flaky], '10'), 'candidate-unresolved');
  assert.equal(
    evaluate([...ten, flaky, clean(22, 'candidate')], '10'),
    'verified'
  );
  assert.equal(
    evaluate(ten, '10', tree, now + 8 * 86400000),
    'candidate-stale'
  );
});

test('prospective merge trees capture both base edits and release-version edits', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'groupi-promotion-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
      .toString()
      .trim();
  const commit = (file, text) => {
    writeFileSync(join(cwd, file), text);
    git('add', file);
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-m',
      file
    );
    return git('rev-parse', 'HEAD');
  };
  git('init', '-b', 'main');
  const base = commit('package.json', '{"version":"1.0.0"}');
  git('checkout', '-b', 'release');
  const head = commit('package.json', '{"version":"1.0.1"}');
  const verified = git('merge-tree', '--write-tree', base, head);
  const history = [...ten, { ...clean(23, 'candidate'), sourceTree: verified }];
  assert.equal(evaluate(history, '10', verified), 'verified');
  assert.equal(
    evaluate(history, '10', git('rev-parse', base + '^{tree}')),
    'candidate-missing'
  );
  git('checkout', 'main');
  const advanced = commit('app.js', 'export const feature = true;');
  assert.equal(
    evaluate(history, '10', git('merge-tree', '--write-tree', advanced, head)),
    'candidate-missing'
  );
});

test('an explicit emergency authorization can be recorded once for its exact commit', () => {
  const sha = 'b'.repeat(40);
  const authorization = {
    approval:
      'https://github.com/groupi-app/groupi/issues/700#issuecomment-123',
    sha,
    reason: 'CI provider outage',
    unavailableChecks: ['Browser promotion'],
    followUp: 'https://github.com/groupi-app/groupi/issues/701',
  };
  const request = { sha, status: 'infrastructure', authorization, history: [] };
  const receipt = recordEmergency(request);
  assert.equal(receipt.sha, sha);
  assert.throws(
    () => recordEmergency({ ...request, history: [receipt] }),
    /already used/
  );
  assert.throws(
    () => recordEmergency({ ...request, sha: tree }),
    /exact commit/
  );
  assert.throws(
    () => recordEmergency({ ...request, status: 'product-failure' }),
    /infrastructure/
  );
});

test('the incident recorder persists one use across processes', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'groupi-emergency-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const sha = 'b'.repeat(40);
  const authorizationFile = join(cwd, 'approval.json');
  const ledger = join(cwd, 'incidents.sqlite');
  writeFileSync(
    authorizationFile,
    JSON.stringify({
      status: 'infrastructure',
      approval:
        'https://github.com/groupi-app/groupi/issues/700#issuecomment-123',
      sha,
      reason: 'Provider outage',
      unavailableChecks: ['Browser promotion'],
      followUp: 'https://github.com/groupi-app/groupi/issues/701',
    })
  );
  const record = () =>
    execFileSync(
      process.execPath,
      [
        new URL('./record-promotion-emergency.mjs', import.meta.url).pathname,
        ledger,
        sha,
        authorizationFile,
      ],
      { stdio: 'pipe' }
    );
  assert.match(record().toString(), /Recorded one-time authorization/);
  assert.throws(record, /already used/);
});
