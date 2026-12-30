import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const alias = 'https://test.groupi.gg';
const backendOrigin = 'https://zany-rooster-824.convex.cloud';
const siteOrigin = 'https://zany-rooster-824.convex.site';
const webPath = '/.well-known/e2e-config.json';
const sha = /^[a-f0-9]{40}$/;
const host = /^groupi-(?!git-)[a-z0-9]+(?:-[a-z0-9]+)*\.vercel\.app$/;
const deploymentId = /^dpl_[a-zA-Z0-9]+$/;
const projectId = /^prj_[a-zA-Z0-9]+$/;
const positiveId = id => Number.isSafeInteger(id) && id > 0;
const validString = (pattern, value) =>
  typeof value === 'string' && pattern.test(value);

export function validWeb(web) {
  return (
    validString(host, web?.deploymentHost) &&
    validString(deploymentId, web?.deploymentId) &&
    validString(projectId, web?.projectId) &&
    validString(sha, web?.commit) &&
    validString(sha, web?.fingerprint) &&
    web.environment === 'preview' &&
    web.branch === 'test' &&
    web.convexUrl === backendOrigin &&
    web.convexSiteUrl === siteOrigin
  );
}

// Trusted provider metadata supplies web; the event is only a trigger.
export async function stagingEvent({
  name,
  repositoryId,
  intendedProjectId,
  actorId,
  currentTestSha,
  web,
  payload,
  claim,
  aliasDeploymentId,
}) {
  if (
    name !== 'deployment_status' ||
    !validWeb(web) ||
    web.projectId !== intendedProjectId
  )
    return null;
  const {
    deployment,
    deployment_status: status,
    repository,
    sender,
  } = payload ?? {};
  if (
    !positiveId(repositoryId) ||
    repository?.id !== repositoryId ||
    !positiveId(actorId) ||
    sender?.id !== actorId ||
    deployment?.creator?.id !== actorId ||
    status?.creator?.id !== actorId ||
    !positiveId(deployment.id) ||
    deployment.sha !== currentTestSha ||
    web.commit !== currentTestSha ||
    !['test', 'refs/heads/test', currentTestSha].includes(deployment.ref) ||
    deployment.production_environment !== false ||
    status.state !== 'success' ||
    (status.environment_url !== `https://${web.deploymentHost}` &&
      (status.environment_url !== alias || aliasDeploymentId !== deployment.id))
  )
    return null;

  const key = `staging-${web.deploymentId}`;
  return (await claim(key)) ? key : null;
}

function matches(actual, expected, keys) {
  return keys.every(key => actual?.[key] === expected[key]);
}

const backendKeys = [
  'deploymentId',
  'commit',
  'fingerprint',
  'environment',
  'origin',
];
async function json(fetcher, url) {
  let response;
  try {
    response = await fetcher(url, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    // Fetch rejects redirects without exposing a status. Never retry an
    // ambiguous alias failure as ordinary propagation.
    if (url === alias + webPath)
      throw new Error('Staging alias request failed or redirected');
    return null;
  }
  if (
    response.redirected ||
    (response.status >= 300 && response.status < 400) ||
    (response.url && response.url !== url)
  ) {
    if (url === alias + webPath)
      throw new Error('Staging alias redirected or changed origin');
    return null;
  }
  try {
    if (response.ok) return await response.json();
  } catch {
    // Keep provider response details and request URLs out of failure reports.
  }
  return null;
}

function requireBackendIdentity(backend) {
  if (
    backend?.deploymentId !== 'zany-rooster-824' ||
    backend.origin !== backendOrigin ||
    backend.environment !== 'staging' ||
    !validString(sha, backend.commit) ||
    !validString(sha, backend.fingerprint)
  )
    throw new Error('Invalid expected staging backend identity');
}

export async function checkStagingBackend(backend, { fetcher = fetch } = {}) {
  requireBackendIdentity(backend);
  const health = await json(fetcher, siteOrigin + '/api/v2/health');
  if (health?.status !== 'ok')
    throw new Error('Staging backend health unavailable');
  const identity = await json(
    fetcher,
    siteOrigin + '/.well-known/staging-identity'
  );
  if (!matches(identity, backend, backendKeys))
    throw new Error('Backend identity mismatch or unavailable');
  return Object.fromEntries(backendKeys.map(key => [key, backend[key]]));
}

export async function checkStagingWeb(web, { fetcher = fetch } = {}) {
  if (!validWeb(web)) throw new Error('Invalid expected staging web identity');
  const webKeys = [
    'deploymentId',
    'projectId',
    'commit',
    'fingerprint',
    'deploymentHost',
    'environment',
    'branch',
    'convexUrl',
    'convexSiteUrl',
  ];
  const immutable = `https://${web.deploymentHost}`;
  if (!matches(await json(fetcher, immutable + webPath), web, webKeys))
    throw new Error('Immutable web identity mismatch or unavailable');

  return Object.fromEntries(webKeys.map(key => [key, web[key]]));
}

export async function checkStaging(
  { web, backend },
  { fetcher = fetch, wait = delay } = {},
  {
    compatible = (frontend, server) =>
      server?.commit === frontend?.commit &&
      server?.fingerprint === frontend?.fingerprint,
  } = {}
) {
  requireBackendIdentity(backend);
  if ((await compatible(web, backend)) !== true)
    throw new Error('Invalid expected staging backend identity');
  const verifiedWeb = await checkStagingWeb(web, { fetcher });
  const webKeys = Object.keys(verifiedWeb);

  for (const ms of [0, 2000, 5000, 10000, 15000]) {
    if (ms) await wait(ms);
    const manifest = await json(fetcher, alias + webPath);
    if (!matches(manifest, web, webKeys)) continue;

    const verifiedBackend = await checkStagingBackend(backend, { fetcher });

    return {
      status: 'verified',
      checkedAt: new Date().toISOString(),
      alias,
      web: verifiedWeb,
      backend: verifiedBackend,
    };
  }
  throw new Error('Staging alias did not converge on the expected deployment');
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  let expected;
  try {
    expected = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  } catch {
    console.error(
      'Staging readiness requires a trusted expected identity JSON file'
    );
    process.exitCode = 1;
  }
  if (!process.exitCode) {
    try {
      console.log(JSON.stringify(await checkStaging(expected), null, 2));
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
