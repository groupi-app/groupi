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
  let pair;
  try {
    pair = await checkStaging(
      expected,
      {
        fetcher: async (url, init) => {
          const response = await fetcher(url, init);
          responses.push(response.status);
          return response;
        },
        wait: async () => {},
      },
      { compatible }
    );
  } catch {
    // The initial immutable identity request short-circuits readiness. For
    // mixed responses we cannot attribute the failure to infrastructure.
    if (responses.length === 1 && temporaryStatus.has(responses[0]))
      return unavailable(true);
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

  if (!(await verifyConfiguration(pair, expected, fetcher).catch(() => false)))
    return { status: 'failed', reason: 'configuration-drift' };

  return { status: 'healthy' };
}
