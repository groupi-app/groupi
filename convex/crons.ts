import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

// Convex supplies this origin when it evaluates the cron definitions on deploy.
// Shared TEST is a Convex preview, so use the backend identity, not its type or
// the Vercel branch. Review these origins if either backend is replaced.
const cloudUrl = process.env.CONVEX_CLOUD_URL;
const fullSchedule =
  cloudUrl === 'https://trustworthy-warthog-524.convex.cloud' ||
  cloudUrl === 'https://zany-rooster-824.convex.cloud';
const expirySweep = fullSchedule ? { minutes: 5 } : { hours: 1 };

// Convex cron expressions use UTC. The off-peak minute avoids the busiest
// top-of-hour scheduling window.
crons.cron(
  'prune push notification history',
  '23 3 * * *',
  internal.pushNotifications.retention.startRetentionCleanup,
  {}
);

crons.interval(
  'prune authorization audit',
  { hours: 1 },
  internal.authorization.mutations.pruneAudit,
  {}
);

crons.interval(
  'prune expired delegated artifacts',
  expirySweep,
  internal.delegatedApps.storage.pruneExpired,
  {}
);

if (fullSchedule) {
  crons.interval(
    'reconcile managed Discord access',
    { minutes: 1 },
    internal.groupDiscord.reconcile.dispatch,
    {}
  );
}

crons.interval(
  'prune bug report receipts',
  expirySweep,
  internal.bugReports.receipts.prune,
  {}
);

crons.interval(
  'prune Discord interaction receipts',
  { hours: 1 },
  internal.discordInteractions.receipts.prune,
  {}
);

crons.interval(
  'recover abandoned E2E fixtures',
  { minutes: 30 },
  internal.e2e.mutations.recoverExpiredFixtures,
  {}
);

export default crons;
