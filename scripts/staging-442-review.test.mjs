import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  inspectCandidate,
  recoveryBlockers,
  target,
} from './staging-442-review.mjs';

import { fixture, expansion } from './staging-442-fixtures.mjs';

test('preflight returns only review evidence and rechecks the PR after probes', async () => {
  const f = fixture();
  assert.equal(
    (await inspectCandidate(f.read, f.fetcher)).status,
    'review-only'
  );
  await assert.rejects(
    inspectCandidate(f.read, url => {
      f.pr.base.sha = target.prior;
      return f.fetcher(url);
    })
  );
});

test('stale, unrelated, incomplete or failing observations block review', async () => {
  for (const change of [
    f => f.pr.head.repo.id++,
    f => (f.pr.state = 'closed'),
    f => (f.pr.mergeable = null),
    f => f.runs.pop(),
    f => (f.runs[0] = f.runs[1]),
    f => (f.runs[0].pull_requests[0].base.sha = target.prior),
    f => (f.runs[0].conclusion = 'failure'),
    f => (f.runs[0].status = 'in_progress'),
    f => (f.runs[0].event = 'push'),
    f => (f.backend.fingerprint = target.tree),
    f => (f.backend.deploymentId = 'other'),
  ]) {
    const f = fixture();
    change(f);
    await assert.rejects(inspectCandidate(f.read, f.fetcher));
  }
});

test('schema expansion requires fresh recovery, capacity and compatible clients', () => {
  const release = expansion();
  assert.deepEqual(recoveryBlockers(release, 100), []);
  for (const change of [
    r => (r.kind = 'routine'),
    r => (r.previousRevision = target.head),
    r => (r.previousCodeAvailable = false),
    r => (r.recoveryPoint.createdAt = 20),
    r => (r.recoveryPoint.retainedUntil = 120),
    r => (r.recoveryPoint.deploymentId = 'other'),
    r => (r.compatibility.olderMobile = false),
    r => (r.compatibility.priorWeb = false),
    r => (r.quota.availableBytes = 1),
    r => (r.quota.retentionAndCountVerified = false),
  ]) {
    const r = globalThis.structuredClone(release);
    change(r);
    assert.ok(recoveryBlockers(r, 100).length);
  }
});

test('manual review template cannot run a provider or consume deployment secrets', () => {
  const source = readFileSync(
    new globalThis.URL(
      '../docs/staging-442-review.yml.example',
      import.meta.url
    ),
    'utf8'
  );
  assert.match(source, /on:\n {2}workflow_dispatch:/);
  assert.match(source, /protected-rollout:\n {4}if: \$\{\{ false \}\}/);
  assert.match(source, /run: exit 1/);
  assert.doesNotMatch(
    source,
    /secrets\.|: write|pull_request_target|workflow_run:|\bpush:/
  );
});
