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
  const responses = [];
  async function observe(url, init) {
    const observation = { url, transient: false };
    responses.push(observation);
    const response = await fetcher(url, init);
    observation.transient =
      !response.redirected && temporaryStatus.has(response.status);
    return response;
  }
  function confirmedOutage() {
    const failed = responses.at(-1);
    return (
      failed?.transient &&
      responses
        .filter(response => response.url === failed.url)
        .every(response => response.transient)
    );
  }
  let pair;
  try {
    pair = await checkStaging(
      expected,
      {
        fetcher: observe,
        wait: async () => {},
      },
      { compatible }
    );
  } catch {
    // Alias convergence can make several attempts at the failing endpoint.
    if (confirmedOutage()) return unavailable(true);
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

  responses.length = 0;
  try {
    if (await verifyConfiguration(pair, expected, observe))
      return { status: 'healthy' };
  } catch {
    if (confirmedOutage()) return unavailable(true);
  }
  return { status: 'failed', reason: 'configuration-drift' };
}
