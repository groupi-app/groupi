const alias = 'test.groupi.gg';
const backendId = 'zany-rooster-824';

// Only the protected controller may supply these bindings. Domain metadata
// cannot prove that automatic production routing or other writers are disabled.
export function stagingVercelRouting({
  teamId,
  projectId,
  token,
  fetcher,
  verifyWriterPolicy,
}) {
  if (
    typeof teamId !== 'string' ||
    !/^team_[a-zA-Z0-9]+$/.test(teamId) ||
    typeof projectId !== 'string' ||
    !/^prj_[a-zA-Z0-9]+$/.test(projectId) ||
    typeof token !== 'string' ||
    !/^\S+$/.test(token)
  )
    throw new Error('Invalid routing configuration');

  async function get(path) {
    const response = await fetcher(
      `https://api.vercel.com/${path}?teamId=${teamId}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      }
    );
    if (response.status !== 200 || response.redirected) return null;
    return response.json();
  }

  async function readAlias(binding) {
    try {
      if (binding.projectId === projectId && binding.alias === alias) {
        const route = await get(`v4/aliases/${alias}`);
        if (
          route?.alias === alias &&
          route.projectId === projectId &&
          route.deletedAt == null &&
          route.redirect == null &&
          typeof route.deploymentId === 'string' &&
          /^dpl_[a-zA-Z0-9]+$/.test(route.deploymentId) &&
          route.deployment?.id === route.deploymentId
        )
          return route.deploymentId;
      }
    } catch {
      // Do not propagate provider responses or credential-bearing errors.
    }
    throw new Error('Shared TEST alias unavailable');
  }

  async function domainReady() {
    const domain = await get(`v9/projects/${projectId}/domains/${alias}`);
    return (
      domain?.name === alias &&
      domain.projectId === projectId &&
      domain.verified === true &&
      domain.gitBranch == null &&
      domain.customEnvironmentId == null &&
      domain.redirect == null
    );
  }

  return {
    readAlias,
    async verifyExclusiveWriters(binding) {
      try {
        if (
          binding.projectId !== projectId ||
          binding.alias !== alias ||
          binding.backendId !== backendId ||
          !(await domainReady())
        )
          return false;
        const deploymentId = await readAlias(binding);
        return (
          (await verifyWriterPolicy({
            teamId,
            projectId,
            alias,
            backendId,
            deploymentId,
          })) === true &&
          (await domainReady()) &&
          (await readAlias(binding)) === deploymentId
        );
      } catch {
        return false;
      }
    },
  };
}
