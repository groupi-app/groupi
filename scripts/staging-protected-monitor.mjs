import { scheduledMonitor } from './staging-monitor-adapter.mjs';
import { stagingMonitorLedger } from './staging-monitor-ledger.mjs';
import { fullRevision } from './staging-rollout-source.mjs';

const positive = value => Number.isSafeInteger(value) && value > 0;

// The protected caller supplies the current authenticated Actions identity
// independently of event payloads, repository checkouts and release receipts.
// No environment discovery, default network transport or activation here.
export async function runProtectedMonitor({
  readAuthenticatedRun,
  controller,
  workflowId,
  projectId,
  botId,
  transport,
  verifyExclusiveWriters,
  readPair,
  github,
  fetcher,
  compatible,
}) {
  let evidence;
  try {
    const run = await readAuthenticatedRun();
    if (
      run.repository !== 'groupi-app/groupi' ||
      run.repositoryId !== 645521167 ||
      run.workflowPath !== '.github/workflows/staging-monitor.yml' ||
      !positive(workflowId) ||
      run.workflowId !== workflowId ||
      run.ref !== 'refs/heads/main' ||
      !fullRevision(controller) ||
      controller === '0'.repeat(40) ||
      run.sha !== controller ||
      run.event !== 'schedule' ||
      run.runAttempt !== 1 ||
      !positive(run.runId) ||
      !positive(botId) ||
      typeof projectId !== 'string' ||
      !/^prj_[a-zA-Z0-9]+$/.test(projectId) ||
      ![
        transport?.readHead,
        transport?.createCommitOnBranch,
        verifyExclusiveWriters,
        readPair,
        github?.list,
        github?.create,
        github?.update,
        fetcher,
      ].every(method => typeof method === 'function') ||
      (compatible !== undefined && typeof compatible !== 'function')
    )
      throw new Error();
    evidence = run.runId;
  } catch {
    throw new Error('Protected monitoring authority unverified');
  }

  // The scheduled role cannot reconcile a held lease.
  const { acquire } = stagingMonitorLedger({
    transport,
    projectId,
    readPair,
    verifyExclusiveWriters,
  });
  return scheduledMonitor({
    acquire,
    github,
    botId,
    evidence,
    compatible,
    async fetcher(url, { signal }) {
      const response = await fetcher(url, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        signal,
      });
      if (response.redirected || (response.url && response.url !== url))
        throw new Error('Monitoring response origin unverified');
      return response;
    },
  });
}
