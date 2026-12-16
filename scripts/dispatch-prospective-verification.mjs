import { createHash } from 'node:crypto';

const queueFields = ['head', 'base', 'revision', 'tree'];
const workflowFields = [
  'repositoryId',
  'workflowId',
  'path',
  'ref',
  'revision',
];
const gitId = value =>
  typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const positiveId = value => Number.isSafeInteger(value) && value > 0;
const branchRef = value =>
  typeof value === 'string' && /^refs\/heads\/[a-zA-Z0-9_/-]+$/.test(value);

const blocked = reason => ({ status: 'blocked', reason });

// The protected caller pins workflow independently of the event and candidate.
// enqueueIfCurrent atomically claims the key with a queue and workflow freshness
// check. Its consumer must repeat those checks before executing verification.
export async function dispatchProspectiveVerification({
  request,
  workflow,
  queueRef,
  transport,
}) {
  if (
    !positiveId(request?.pullRequest) ||
    !queueFields.every(field => gitId(request[field])) ||
    typeof request.context !== 'string' ||
    !/^[a-f0-9]{64}$/.test(request.context) ||
    !branchRef(queueRef) ||
    !queueRef.startsWith('refs/heads/gh-readonly-queue/')
  ) {
    return blocked('invalid-verification-request');
  }
  if (
    !positiveId(workflow?.repositoryId) ||
    !positiveId(workflow?.workflowId) ||
    typeof workflow.path !== 'string' ||
    !/^\.github\/workflows\/[a-zA-Z0-9_-]+\.ya?ml$/.test(workflow.path) ||
    !branchRef(workflow.ref) ||
    !gitId(workflow.revision)
  ) {
    return blocked('unverified-workflow');
  }

  try {
    const observed = await transport.readWorkflow(workflow);
    if (
      observed?.provenance !== 'verified' ||
      !workflowFields.every(field => observed[field] === workflow[field])
    ) {
      return blocked('unverified-workflow');
    }

    const live = await transport.readQueue(workflow.repositoryId, queueRef);
    if (
      live?.queueRef !== queueRef ||
      !Array.isArray(live.pullRequests) ||
      live.pullRequests.length !== 1 ||
      live.pullRequests[0] !== request.pullRequest ||
      !queueFields.every(field => live[field] === request[field])
    ) {
      return blocked('queue-candidate-changed');
    }

    const key = createHash('sha256')
      .update(
        JSON.stringify([
          ...workflowFields.map(field => workflow[field]),
          queueRef,
          request.pullRequest,
          ...queueFields.map(field => request[field]),
          request.context,
        ])
      )
      .digest('hex');
    const status = await transport.enqueueIfCurrent({
      key,
      request,
      workflow,
      queueRef,
    });

    if (status === 'requested' || status === 'duplicate')
      return { status, key };
    if (status === 'stale') return blocked('queue-or-workflow-changed');
    return blocked('verification-dispatch-unconfirmed');
  } catch {
    return blocked('verification-dispatch-unavailable');
  }
}
