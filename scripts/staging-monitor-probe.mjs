import { verifyConfiguration } from '../packages/web/scripts/staging-smoke.mjs';
import { checkStaging } from './staging-readiness.mjs';

const temporaryStatus = new Set([502, 503, 504]);
const unavailable = transient => ({
  status: 'failed',
  reason: 'public-unavailable',
  transient,
});

export async function probeStaging(
  expected,
  { fetcher = fetch, compatible } = {}
) {
  let confirmedOutage = false;
  async function observe(url, init) {
    confirmedOutage = false;
    const response = await fetcher(url, init);
    confirmedOutage =
      !response.redirected &&
      (!response.url || response.url === url) &&
      temporaryStatus.has(response.status);
    return response;
  }
  let pair;
  try {
    pair = await checkStaging(
      expected,
      {
        fetcher: observe,
        // Only rollout waits for alias convergence. The monitor owns one retry.
        wait: async () => {
          throw new Error('Alias not current');
        },
      },
      { compatible }
    );
  } catch {
    if (confirmedOutage) return unavailable(true);
    return { status: 'failed', reason: 'pair-unverified' };
  }

  for (const origin of [pair.alias, 'https://' + pair.web.deploymentHost]) {
    try {
      const response = await fetcher(origin + '/', {
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      });
      await response.body?.cancel();
      if (!response.ok || response.redirected)
        return unavailable(
          !response.redirected && temporaryStatus.has(response.status)
        );
    } catch {
      return unavailable(false);
    }
  }

  confirmedOutage = false;
  try {
    if (await verifyConfiguration(pair, expected, observe))
      return { status: 'healthy' };
  } catch {
    if (confirmedOutage) return unavailable(true);
  }
  return { status: 'failed', reason: 'configuration-drift' };
}
