import { query } from '../_generated/server';
import { v } from 'convex/values';
import { requireEventMembership } from '../auth';
import { readSync } from './mutations';

export const getDiscordEventInfo = query({
  args: { eventId: v.id('events') },
  handler: async (ctx, { eventId }) => {
    await requireEventMembership(ctx, eventId);
    const { event, config, target, failure, lease } = await readSync(
      ctx,
      eventId
    );
    if (!config && !target && !failure && !lease) return null;
    const status = lease
      ? 'syncing'
      : failure
        ? failure.retrying
          ? 'retrying'
          : 'failed'
        : target && target.guildId === config?.guildId && event?.chosenDateTime
          ? 'synced'
          : config && !event?.chosenDateTime && !target
            ? 'waiting'
            : 'syncing';
    return {
      discordEventId: target?.discordEventId ?? null,
      guildId: target?.guildId ?? config?.guildId ?? null,
      guildName:
        target && target.guildId !== config?.guildId
          ? null
          : (config?.guildName ?? null),
      syncedAt: target?.syncedAt ?? null,
      error: failure?.error ?? null,
      status,
    } as const;
  },
});
