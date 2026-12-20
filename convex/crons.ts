import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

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
  { minutes: 5 },
  internal.delegatedApps.storage.pruneExpired,
  {}
);

crons.interval(
  'reconcile managed Discord access',
  { minutes: 1 },
  internal.groupDiscord.reconcile.dispatch,
  {}
);

crons.interval(
  'prune bug report receipts',
  { minutes: 5 },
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
