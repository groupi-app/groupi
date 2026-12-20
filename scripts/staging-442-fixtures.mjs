import assert from 'node:assert/strict';
import { target } from './staging-442-review.mjs';

export function fixture() {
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
    pull_requests: [globalThis.structuredClone(pr)],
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
    globalThis.Response.json(
      url.endsWith('/health') ? { status: 'ok' } : backend
    );
  return { pr, runs, backend, read, fetcher };
}

export function expansion() {
  return {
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
}
