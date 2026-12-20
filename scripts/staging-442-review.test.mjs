import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  inspectCandidate,
  recoveryBlockers,
  target,
} from './staging-442-review.mjs';

function fixture() {
  const repo = { id: 645521167 };
  const pr = {
    number: 442,
    state: 'open',
    mergeable: true,
    head: { repo, ref: 'codex/report-bug-test', sha: target.head },
    base: { repo, ref: 'test', sha: target.base },
  };
  const runs = [
    [370495402, 'cli'],
    [228119859, 'test'],
    [456025100, 'isolated-browser-suite'],
    [456020176, 'local-browser-proof'],
    [230550524, 'changeset-check'],
  ].map(([workflow_id, name]) => ({
    workflow_id,
    path: '.github/workflows/' + name + '.yml',
    head_repository: repo,
    head_sha: target.head,
    head_branch: pr.head.ref,
    pull_requests: [structuredClone(pr)],
    event: 'pull_request',
    status: 'completed',
    conclusion: 'success',
  }));
  const backend = {
    deploymentId: target.deployment,
    commit: target.prior,
    fingerprint: target.priorTree,
    environment: 'staging',
    origin: 'https://zany-rooster-824.convex.cloud',
  };
  const read = path => {
    if (path === 'pulls/442') return pr;
    if (path === 'git/commits/' + target.head)
      return { sha: target.head, tree: { sha: target.tree } };
    assert.ok(path.startsWith('actions/runs?head_sha=' + target.head));
    return { total_count: runs.length, workflow_runs: runs };
  };
  const fetcher = async url =>
    Response.json(url.endsWith('/health') ? { status: 'ok' } : backend);
  return { pr, runs, backend, read, fetcher };
}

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
  const release = {
    kind: 'expansion',
    deploymentId: target.deployment,
    previousRevision: target.prior,
    candidateRevision: target.head,
    previousCodeAvailable: true,
    recoveryDeadline: 150,
    maxBackupAgeMs: 20,
    recoveryPoint: {
      verified: true,
      deploymentId: target.deployment,
      revision: target.prior,
      createdAt: 90,
      retainedUntil: 200,
    },
    compatibility: {
      revision: target.head,
      existingRecords: true,
      olderMobile: true,
      priorWeb: true,
    },
    quota: {
      availableBytes: 2,
      requiredBytes: 1,
      retentionAndCountVerified: true,
    },
  };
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
    const r = structuredClone(release);
    change(r);
    assert.ok(recoveryBlockers(r, 100).length);
  }
});

test('manual review template cannot run a provider or consume deployment secrets', () => {
  const source = readFileSync(
    new URL('../docs/staging-442-review.yml.example', import.meta.url),
    'utf8'
  );
  assert.match(source, /on:\n  workflow_dispatch:/);
  assert.match(source, /protected-rollout:\n    if: \$\{\{ false \}\}/);
  assert.match(source, /run: exit 1/);
  assert.doesNotMatch(
    source,
    /secrets\.|: write|pull_request_target|workflow_run:|\bpush:/
  );
});
