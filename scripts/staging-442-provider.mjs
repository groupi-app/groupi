import { request } from 'node:http';
import { pathToFileURL } from 'node:url';
import process from 'node:process';
import pins from './staging-442-jobs.json' with { type: 'json' };
import {
  api,
  inspectSource,
  recoveryBlockers,
  requireCandidate,
  target,
} from './staging-442-review.mjs';
import { checkStagingBackend } from './staging-readiness.mjs';
import { stagingFileLedger } from './staging-rollout-adapter.mjs';

export const priorWeb = Object.freeze({
  deploymentId: 'dpl_FrDXNEyjv4DirvrTShywTNhajCqp',
  projectId: 'prj_2QsZV5SuXDLJut4BlSWKspAAJo5Z',
  deploymentHost: 'groupi-2uw1fb0cj-theias-stuff.vercel.app',
  commit: target.base,
  fingerprint: '447e3204d08f3ffea29805426ad1e4d5c65e0769',
  branch: 'test',
  environment: 'preview',
  convexUrl: 'https://zany-rooster-824.convex.cloud',
  convexSiteUrl: 'https://zany-rooster-824.convex.site',
});

function matches(actual, expected) {
  return Object.entries(expected).every(
    ([key, value]) => actual?.[key] === value
  );
}

function checkJobs(read, run) {
  const pin = pins[run.workflow_id];
  if (run.id !== pin.run || run.run_attempt !== 1)
    throw new Error('Unreviewed CI run');
  const pending = new Map(Object.entries(pin.jobs));
  const result = read('actions/runs/' + pin.run + '/jobs?per_page=100');
  if (
    result.total_count !== pending.size ||
    result.jobs.length !== pending.size
  )
    throw new Error('Incomplete CI inventory');
  for (const job of result.jobs) {
    if (
      !pending.has(job.name) ||
      !matches(job, {
        run_id: pin.run,
        run_attempt: 1,
        head_sha: target.head,
        status: 'completed',
        conclusion: pending.get(job.name),
      })
    )
      throw new Error('Unexpected CI job');
    pending.delete(job.name);
  }
}

async function observe(read, fetcher, commit, fingerprint) {
  for (const run of inspectSource(read)) checkJobs(read, run);
  const alias = await fetcher(
    'https://test.groupi.gg/.well-known/e2e-config.json',
    {
      redirect: 'error',
      cache: 'no-store',
      signal: globalThis.AbortSignal.timeout(10000),
    }
  );
  if (!alias.ok || alias.redirected || !matches(await alias.json(), priorWeb))
    throw new Error('Unexpected TEST alias');
  await checkStagingBackend(
    {
      deploymentId: target.deployment,
      origin: priorWeb.convexUrl,
      environment: 'staging',
      commit,
      fingerprint,
    },
    { fetcher }
  );
  const branch = read('branches/test');
  if (branch.protected !== true || branch.commit?.sha !== target.base)
    throw new Error('Protected TEST moved');
  requireCandidate(read('pulls/442'));
}

// Only the separately protected host may call this entry point. The socket is
// provisioned per approved job. No request-controlled source, globalThis.URL or command.
function broker(operation, reviewId) {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('TEST broker unavailable'));
    const req = request(
      {
        socketPath: '/run/groupi/test-442.sock',
        path: '/v1/' + operation,
        method: 'POST',
        agent: false,
        signal: globalThis.AbortSignal.timeout(
          operation === 'expand' ? 600000 : 15000
        ),
        headers: { 'Content-Type': 'application/json' },
      },
      res => {
        let body = '';
        res.on('error', fail);
        res.setEncoding('utf8');
        res.on('data', part => {
          body += part;
          if (body.length > 32768) res.destroy(new Error('Invalid response'));
        });
        res.on('end', () => {
          if (res.statusCode !== 200 || !res.complete) return fail();
          try {
            resolve(JSON.parse(body));
          } catch {
            fail();
          }
        });
      }
    );
    req.on('error', fail);
    req.end(
      JSON.stringify({
        repositoryId: 645521167,
        pr: 442,
        target,
        priorWeb,
        reviewId,
      })
    );
  });
}

export async function protectedExpansion({
  ledger = stagingFileLedger('/var/lib/groupi/staging'),
  read = api,
  fetcher = globalThis.fetch,
  exchange = broker,
  now = Date.now,
} = {}) {
  return ledger.withExclusiveRollout(async () => {
    let claimed = false;
    try {
      await observe(read, fetcher, target.prior, target.priorTree);
      const facts = await exchange('inspect');
      await observe(read, fetcher, target.prior, target.priorTree);
      const time = now();
      if (
        typeof facts?.reviewId !== 'string' ||
        !/^[a-f0-9]{64}$/.test(facts.reviewId) ||
        !matches(facts?.target, target) ||
        !matches(facts?.priorWeb, priorWeb) ||
        facts.release?.priorWebDeploymentId !== priorWeb.deploymentId ||
        facts.release.recoveryDeadline - time <= 600000 ||
        !matches(facts, {
          independentApproval: true,
          protectedSource: true,
          canonicalCodegen: true,
          isolatedArtifact: true,
          restoreVerified: true,
          exclusiveWriters: true,
        }) ||
        !Number.isSafeInteger(facts.observedAt) ||
        facts.observedAt > time ||
        time - facts.observedAt > 30000 ||
        recoveryBlockers(facts.release, time).length
      )
        return { status: 'blocked' };
      // Any ambiguous claim or write requires manual reconciliation.
      claimed = true;
      if (!(await ledger.claim(target.head))) return { status: 'owner-review' };
      const started = now();
      if (
        started < time ||
        facts.release.recoveryDeadline - started <= 600000 ||
        started - facts.observedAt > 30000 ||
        recoveryBlockers(facts.release, started).length
      )
        return { status: 'owner-review' };
      const receipt = await exchange('expand', facts.reviewId);
      if (
        !matches(receipt, {
          reviewId: facts.reviewId,
          status: 'expanded',
          deploymentId: target.deployment,
          commit: target.head,
          fingerprint: target.tree,
          aliasDeploymentId: priorWeb.deploymentId,
        })
      )
        return { status: 'owner-review' };
      await observe(read, fetcher, target.head, target.tree);
      return { status: 'backend-verified', revision: target.head };
    } catch {
      return { status: claimed ? 'owner-review' : 'blocked' };
    }
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await observe(api, globalThis.fetch, target.prior, target.priorTree);
    globalThis.console.log(
      'Review only. Pinned jobs, PR, protected TEST, alias and prior backend matched.'
    );
  } catch {
    globalThis.console.error('TEST observation failed. No release attempted.');
    process.exitCode = 1;
  }
}
