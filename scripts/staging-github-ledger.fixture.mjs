import { createHash } from 'node:crypto';
import { appendEvidence } from './trusted-evidence-proof.mjs';
import { Buffer } from 'node:buffer';

export const now = Date.parse('2026-12-28T12:05:00Z');
export function fixture(overrides = {}) {
  const approval = {
    requestKind: 'automatic',
    repository: 'groupi-app/groupi',
    repositoryId: 123,
    workflowId: 42,
    controllerRef: 'refs/heads/main',
    controller: 'a'.repeat(40),
    ref: 'refs/heads/test',
    revision: 'b'.repeat(40),
    tree: 'c'.repeat(40),
    configuration: { web: 'd'.repeat(40), backend: 'e'.repeat(40) },
    projectId: 'prj_Example',
    alias: 'test.groupi.gg',
    backendId: 'zany-rooster-824',
    runId: 12,
    runAttempt: 1,
    policy: 'f'.repeat(40),
    tests: '1'.repeat(40),
    pullRequest: 582,
    approvalId: 99,
    ownerId: 88,
    approvedAt: now - 310000,
    expiresAt: now + 1000,
    qualificationDigest: '2'.repeat(64),
    ...overrides,
  };
  const manifestDigest = createHash('sha256')
    .update(JSON.stringify(approval))
    .digest('hex');
  const {
    repositoryId,
    workflowId,
    runId,
    runAttempt,
    revision: source,
    policy,
    tests,
  } = approval;
  const records = appendEvidence([], {
    repositoryId,
    workflowId,
    runId,
    runAttempt,
    source,
    policy,
    tests,
    observedAt: '2026-12-28T12:00:00Z',
    manifestDigest,
  });
  return {
    approval,
    records,
    checkpoint: records[0].digest,
    now,
    verifiedQualificationDigest: '2'.repeat(64),
  };
}

export function repository() {
  let head = '1'.repeat(40);
  let contents = '[]';
  return {
    async readHead() {
      return { oid: head, contents };
    },
    async createCommitOnBranch(input) {
      if (head !== input.expectedHeadOid) throw new Error('conflict');
      contents = Buffer.from(
        input.fileChanges.additions[0].contents,
        'base64'
      ).toString();
      head = createHash('sha1').update(contents).digest('hex');
      return { commit: { oid: head } };
    },
    history: () => JSON.parse(contents),
  };
}
