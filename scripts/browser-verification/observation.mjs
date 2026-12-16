import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';

export const browsers = ['chromium', 'firefox', 'webkit'];
export const shaPattern = /^[0-9a-f]{40}$/;
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;

const stagingOrigin = 'https://test.groupi.gg';
const previewOrigin = /^https:\/\/groupi-[a-z0-9-]+\.vercel\.app$/;

// Only the fixed staging alias supplies deployment identity. Never follow or
// request a URL supplied by a deployment event.
export async function readStagingManifest(fetcher = fetch) {
  const response = await fetcher(
    stagingOrigin + '/.well-known/e2e-config.json',
    {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    }
  );
  if (!response.ok) throw new Error('Staging manifest unavailable');
  return response.json();
}

export function eventClaim({
  name,
  payload,
  deploymentActor,
  dispatchId,
  ref,
}) {
  if (name === 'deployment_status') {
    const { deployment, deployment_status: status } = payload;
    if (
      !positiveInteger(deployment?.id) ||
      !shaPattern.test(deployment.sha) ||
      !['test', 'refs/heads/test', deployment.sha].includes(deployment.ref) ||
      deployment.production_environment !== false ||
      status?.state !== 'success' ||
      (status.environment_url !== stagingOrigin &&
        !previewOrigin.test(status.environment_url)) ||
      !positiveInteger(deployment.creator?.id) ||
      String(deployment.creator.id) !== deploymentActor ||
      status.creator?.id !== deployment.creator.id
    )
      return null;
    return {
      id: 'staging-' + deployment.id,
      revision: deployment.sha,
      kind: 'staging',
      generation: deployment.id,
    };
  }
  if (
    name !== 'workflow_dispatch' ||
    ref !== 'refs/heads/main' ||
    !/^\d{1,20}$/.test(dispatchId ?? '') ||
    !shaPattern.test(payload.inputs?.revision ?? '')
  )
    return null;
  return {
    id: 'candidate-' + dispatchId,
    revision: payload.inputs.revision,
    kind: 'candidate',
  };
}

export function admitEvent(event) {
  const claim = eventClaim(event);
  if (!claim || event.isRecorded?.(claim)) return claim;
  if (claim.kind === 'candidate') return event.isTrustedRevision ? claim : null;
  const { manifest, stagingSha, payload } = event;
  const origin = payload.deployment_status.environment_url;
  if (
    claim.revision !== stagingSha ||
    manifest?.commit !== stagingSha ||
    manifest.branch !== 'test' ||
    manifest.environment !== 'preview' ||
    manifest.convexUrl !== 'https://zany-rooster-824.convex.cloud' ||
    (origin !== stagingOrigin &&
      origin !== 'https://' + manifest.deploymentHost)
  )
    return null;
  return claim;
}

// A success status may arrive before the staging alias has moved. No
// credentials, fixture state or provider resources are acquired while waiting.
export async function resolveEvent(
  event,
  read = readStagingManifest,
  wait = delay
) {
  const claim = eventClaim(event);
  if (
    !claim ||
    claim.kind !== 'staging' ||
    event.isRecorded?.(claim) ||
    event.stagingSha !== claim.revision
  )
    return admitEvent(event);
  for (const ms of [0, 2000, 5000, 10000, 15000]) {
    if (ms) await wait(ms);
    const manifest = await read().catch(() => null);
    const admitted = admitEvent({ ...event, manifest });
    if (admitted) return admitted;
  }
  throw new Error('Staging alias did not confirm the current deployment');
}

const retryStatuses = new Set([
  'passed',
  'failed',
  'timedOut',
  'skipped',
  'interrupted',
]);
const caseStatuses = new Set(['expected', 'unexpected', 'flaky', 'skipped']);
const specPath = /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.spec\.ts$/;

function caseKey(browser, spec) {
  if (
    !specPath.test(spec.file) ||
    !positiveInteger(spec.line) ||
    typeof spec.title !== 'string'
  )
    throw new Error('Invalid browser case');
  return createHash('sha256')
    .update(JSON.stringify([browser, spec.file, spec.line, spec.title]))
    .digest('hex');
}

export function assessHarnessRun(
  browser,
  { inventory, report, exitCode },
  exceptions
) {
  const result = assessBrowser(browser, report, exceptions);
  if (result.status !== 'clean') return result;
  const incomplete = { ...result, status: 'infrastructure' };
  try {
    if (exitCode !== 0 || inventory.errors?.length !== 0) return incomplete;
    const required = new Set();
    for (const spec of walk(inventory.suites)) {
      const key = caseKey(browser, spec);
      if (
        spec.tests.length !== 1 ||
        spec.tests[0].projectName !== browser ||
        required.has(key)
      )
        return incomplete;
      required.add(key);
    }
    return required.size === result.cases.length &&
      result.cases.every(({ key }) => required.delete(key)) &&
      !required.size
      ? result
      : incomplete;
  } catch {
    return incomplete;
  }
}

export function assessBrowser(
  browser,
  raw,
  exceptions = {},
  today = new Date().toISOString().slice(0, 10)
) {
  const cases = [];
  const infra = { browser, status: 'infrastructure', cases: [] };
  try {
    if (!browsers.includes(browser) || raw.errors?.length !== 0) return infra;
    for (const spec of walk(raw.suites)) {
      const key = caseKey(browser, spec);
      for (const entry of spec.tests) {
        if (
          entry.projectName !== browser ||
          !caseStatuses.has(entry.status) ||
          !Array.isArray(entry.results) ||
          !entry.results.every(
            (attempt, index) =>
              attempt.retry === index && retryStatuses.has(attempt.status)
          )
        )
          return infra;
        const attempts = entry.results.map(result => result.status);
        const result = {
          key,
          file: spec.file,
          line: spec.line,
          attempts,
          status: entry.status,
        };
        if (entry.status === 'skipped') {
          const approval = exceptions[key];
          if (
            approval?.reason &&
            positiveInteger(approval.issue) &&
            /^\d{4}-\d\d-\d\d$/.test(approval.reviewDate) &&
            approval.reviewDate >= today
          ) {
            const { reason, issue, reviewDate, alternative } = approval;
            result.exception = { reason, issue, reviewDate, alternative };
          } else result.status = 'unexpected-skip';
        } else if (!attempts.length || attempts.includes('interrupted'))
          return infra;
        // A Playwright expected failure is still a failed journey in observation.
        else if (entry.status === 'expected' && attempts[0] !== 'passed')
          result.status = 'unexpected';
        else if (attempts.length > 1 && attempts.at(-1) === 'passed')
          result.status = 'flaky';
        cases.push(result);
      }
    }
  } catch {
    return infra;
  }
  if (!cases.length || !cases.some(entry => entry.status !== 'skipped'))
    return infra;
  const status =
    [
      ['unexpected-skip', 'unexpected-skip'],
      ['unexpected', 'product-failure'],
      ['flaky', 'flaky'],
    ].find(([outcome]) => cases.some(entry => entry.status === outcome))?.[1] ??
    'clean';
  return { browser, status, cases };
}

function* walk(suites) {
  for (const suite of suites) {
    yield* suite.specs ?? [];
    yield* walk(suite.suites ?? []);
  }
}

export function reportStatus(result) {
  if (result.cleanup?.status !== 'confirmed') return 'cleanup-failed';
  if (result.isolation === false) return 'isolation-failure';
  for (const status of ['unexpected-skip', 'product-failure', 'flaky']) {
    if (result.browsers.some(result => result.status === status)) return status;
  }
  if (result.canceled) return 'canceled';
  if (
    result.environment !== 'verified' ||
    result.isolation !== true ||
    result.browsers.length !== browsers.length ||
    !browsers.every(browser =>
      result.browsers.some(
        result => result.browser === browser && result.status === 'clean'
      )
    )
  )
    return 'infrastructure';
  return 'clean';
}

export function qualifyingStreak(history) {
  const revisions = new Set();
  for (const { kind, status, revision } of history) {
    if (kind !== 'staging') continue;
    if (status === 'clean') revisions.add(revision);
    else if (!['infrastructure', 'canceled'].includes(status))
      revisions.clear();
  }
  return revisions.size;
}
