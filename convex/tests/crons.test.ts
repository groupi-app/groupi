import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => vi.unstubAllEnvs());

async function loadCrons(cloudUrl: string | undefined) {
  vi.resetModules();
  vi.stubEnv('CONVEX_CLOUD_URL', cloudUrl);
  const { default: crons } = await import('../crons');
  return crons.crons;
}

const interval = (
  name: string,
  period: { minutes: number } | { hours: number }
) => ({
  name,
  args: [{}],
  schedule: { type: 'interval', ...period },
});

const maintenance = (expirySweep: { minutes: number } | { hours: number }) => ({
  'prune push notification history': {
    name: 'pushNotifications/retention:startRetentionCleanup',
    args: [{}],
    schedule: { type: 'cron', cron: '23 3 * * *' },
  },
  'prune authorization audit': interval('authorization/mutations:pruneAudit', {
    hours: 1,
  }),
  'prune expired delegated artifacts': interval(
    'delegatedApps/storage:pruneExpired',
    expirySweep
  ),
  'prune bug report receipts': interval(
    'bugReports/receipts:prune',
    expirySweep
  ),
  'prune Discord interaction receipts': interval(
    'discordInteractions/receipts:prune',
    { hours: 1 }
  ),
  'recover abandoned E2E fixtures': interval(
    'e2e/mutations:recoverExpiredFixtures',
    { minutes: 30 }
  ),
});

test.each([
  ['production', 'https://trustworthy-warthog-524.convex.cloud'],
  ['shared TEST', 'https://zany-rooster-824.convex.cloud'],
])('%s registers the full schedule at the existing cadence', async (_, url) => {
  expect(await loadCrons(url)).toEqual({
    ...maintenance({ minutes: 5 }),
    'reconcile managed Discord access': interval(
      'groupDiscord/reconcile:dispatch',
      { minutes: 1 }
    ),
  });
});

test.each([
  ['a branch preview', 'https://branch-preview-123.convex.cloud'],
  ['an unidentified runtime', undefined],
])('%s registers only maintenance and fixture recovery', async (_, url) => {
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'test');
  expect(await loadCrons(url)).toEqual(maintenance({ hours: 1 }));
});
