import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { assessBackendRelease } from './staging-backend-recovery.mjs';
import { checkStagingBackend } from './staging-readiness.mjs';

const repo = 'groupi-app/groupi';
const repoId = 645521167;
const branch = 'codex/report-bug-test';
const workflows = new Map([
  [370495402, 'cli'],
  [228119859, 'test'],
  [456025100, 'isolated-browser-suite'],
  [456020176, 'local-browser-proof'],
  [230550524, 'changeset-check'],
]);

export const target = Object.freeze({
  head: '91bf5568408d9d00244fb8c0e30749540522f977',
  tree: '75bf41e59dccac8014dd3aab893496f680367be6',
  base: '475f75159defe6b99131b09fb6bca83da2a14ae5',
  prior: '6e402f15b1b9769e92d075a7b0e7f20d95510ceb',
  priorTree: '8e1926deec57c5d64f99f60a4dbe4f597ecad110',
  deployment: 'zany-rooster-824',
});

export function api(path) {
  return JSON.parse(
    execFileSync(
      'gh',
      ['api', '--hostname', 'github.com', 'repos/' + repo + '/' + path],
      {
        timeout: 30000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    )
  );
}

export function requireCandidate(pr) {
  if (
    pr.number !== 442 ||
    pr.state !== 'open' ||
    pr.mergeable !== true ||
    pr.base?.repo?.id !== repoId ||
    pr.head?.repo?.id !== repoId ||
    pr.base.ref !== 'test' ||
    pr.base.sha !== target.base ||
    pr.head.ref !== branch ||
    pr.head.sha !== target.head
  )
    throw new Error('Candidate or TEST changed');
}

export function inspectSource(read = api) {
  requireCandidate(read('pulls/442'));
  const commit = read('git/commits/' + target.head);
  if (commit.sha !== target.head || commit.tree?.sha !== target.tree)
    throw new Error('Candidate tree differs');

  const runs = read(
    'actions/runs?head_sha=' + target.head + '&event=pull_request&per_page=100'
  );
  if (
    runs.total_count !== workflows.size ||
    runs.workflow_runs.length !== workflows.size
  )
    throw new Error('Review changed workflow inventory');
  const expected = new Map(workflows);
  for (const run of runs.workflow_runs) {
    if (
      !expected.has(run.workflow_id) ||
      run.path !==
        '.github/workflows/' + expected.get(run.workflow_id) + '.yml' ||
      run.head_sha !== target.head ||
      run.head_branch !== branch ||
      run.head_repository?.id !== repoId ||
      run.event !== 'pull_request' ||
      !run.pull_requests?.some(
        p =>
          p.number === 442 &&
          p.base?.sha === target.base &&
          p.head?.sha === target.head
      ) ||
      run.status !== 'completed' ||
      run.conclusion !== 'success'
    )
      throw new Error('Missing or unsuccessful candidate checks');
    expected.delete(run.workflow_id);
  }
  return runs.workflow_runs;
}

export async function inspectCandidate(read = api, fetcher = globalThis.fetch) {
  inspectSource(read);
  await checkStagingBackend(
    {
      deploymentId: target.deployment,
      commit: target.prior,
      fingerprint: target.priorTree,
      environment: 'staging',
      origin: 'https://zany-rooster-824.convex.cloud',
    },
    { fetcher }
  );
  requireCandidate(read('pulls/442'));
  return { status: 'review-only', ...target, workflowCount: workflows.size };
}

// The future trusted provider must supply fresh facts inside its durable lease.
// No dispatch input, PR artifact or dashboard observation can authorize a write.
export function recoveryBlockers(release, now = Date.now()) {
  if (
    !Number.isSafeInteger(now) ||
    now <= 0 ||
    release?.kind !== 'expansion' ||
    release.deploymentId !== target.deployment ||
    release.previousRevision !== target.prior ||
    release.candidateRevision !== target.head
  )
    return ['invalid-expansion-target'];
  const blockers = assessBackendRelease({ ...release, now }).blockers;
  const point = release.recoveryPoint;
  if (
    !Number.isSafeInteger(release.maxBackupAgeMs) ||
    release.maxBackupAgeMs <= 0 ||
    !Number.isSafeInteger(point?.createdAt) ||
    now - point.createdAt > release.maxBackupAgeMs
  )
    blockers.push('backup-freshness-unproven');
  if (release.quota?.retentionAndCountVerified !== true)
    blockers.push('backup-limits-unproven');
  return blockers;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    globalThis.console.log(JSON.stringify(await inspectCandidate()));
  } catch {
    globalThis.console.error(
      'TEST candidate preflight failed. Review source, CI and backend identity.'
    );
    process.exitCode = 1;
  }
}
