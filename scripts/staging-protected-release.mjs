import { verifyReleaseEvidence } from './protected-release-claim.mjs';
import { stagingGitHubLedger } from './staging-github-ledger.mjs';
import {
  createStagingRolloutAdapter,
  stagingPush,
} from './staging-rollout-adapter.mjs';
import { runStagingRollout } from './staging-rollout.mjs';

// Only protected callers supply dependencies. Never load code, credentials or
// approval data from the candidate checkout. No workflow invokes this yet.
export async function runProtectedRelease({
  readController,
  readPush,
  readEvidence,
  verifyMerge,
  currentTest,
  transport,
  provider,
  controls,
  browserTypes,
  fetcher,
  smokePolicy,
  cwd,
  clock = Date.now,
}) {
  const blocked = { status: 'blocked-admission', advisory: true };
  try {
    const context = structuredClone(await readController());
    const push = stagingPush(await readPush(), context.repositoryId);
    if (
      !push ||
      context.repositoryId !== 645521167 ||
      !controls ||
      !cwd ||
      typeof fetcher !== 'function' ||
      !['chromium', 'firefox', 'webkit'].every(
        name => typeof browserTypes?.[name]?.launch === 'function'
      )
    )
      return blocked;
    const evidence = structuredClone(await readEvidence(push.revision));
    const approval = verifyReleaseEvidence({ ...evidence, now: clock() });
    if (
      ![
        'repository',
        'repositoryId',
        'controllerRef',
        'controller',
        'workflowId',
        'runId',
        'runAttempt',
        'ownerId',
        'projectId',
        'policy',
        'tests',
        'requestKind',
      ].every(key => context[key] === approval[key]) ||
      approval.revision !== push.revision
    )
      return blocked;
    const { projectId, pullRequest, requestKind: kind, revision } = approval;
    const ledger = stagingGitHubLedger({
      transport,
      currentTest,
      clock,
      projectId,
      readEvidence: () => evidence,
      verifyExclusiveWriters: () =>
        provider.verifyExclusiveWriters({
          projectId,
          alias: approval.alias,
          backendId: approval.backendId,
        }),
    });
    const adapter = createStagingRolloutAdapter({
      cwd,
      projectId,
      ledger,
      provider,
      currentTest,
      authorizedPush: push,
      verifyMerge: () =>
        verifyMerge({
          revision,
          pullRequest,
          repositoryId: context.repositoryId,
        }),
      controls,
      browserTypes,
      smokePolicy,
    });
    try {
      return await runStagingRollout({ kind, revision }, adapter, {
        fetcher,
        now: clock,
      });
    } catch {
      // A lost acknowledgement can leave a durable claim. Never retry here.
      return {
        status: 'owner-review',
        advisory: true,
        candidateRevision: revision,
      };
    }
  } catch {
    return blocked;
  }
}
