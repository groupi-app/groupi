import {
  internalMutation,
  mutation,
  type MutationCtx,
  type QueryCtx,
} from '../_generated/server';
import { v } from 'convex/values';
import {
  buildDiscordPublication,
  type DiscordPublicationConfig,
} from '@groupi/shared/utils';
import type { Id } from '../_generated/dataModel';
import { createNotification } from '../lib/notifications';
import { internal } from '../_generated/api';
import { requireAuth, requireEventRole } from '../auth';

/**
 * Replace the caller's short-lived guild authorization records after a fresh
 * Discord API guild fetch.
 */
export const replaceGuildAuthorizations = internalMutation({
  args: {
    guilds: v.array(
      v.object({
        guildId: v.string(),
        guildName: v.string(),
        botInstalled: v.boolean(),
      })
    ),
  },
  returns: v.null(),
  handler: async (ctx, { guilds }) => {
    const { person } = await requireAuth(ctx);
    const existing = await ctx.db
      .query('discordGuildAuthorizations')
      .withIndex('by_person', q => q.eq('personId', person._id))
      .collect();

    await Promise.all(existing.map(record => ctx.db.delete(record._id)));

    const authorizedAt = Date.now();
    await Promise.all(
      guilds.map(guild =>
        ctx.db.insert('discordGuildAuthorizations', {
          personId: person._id,
          guildId: guild.guildId,
          guildName: guild.guildName,
          botInstalled: guild.botInstalled,
          authorizedAt,
        })
      )
    );

    return null;
  },
});

type EventId = Id<'events'>;
type Target = { guildId: string; discordEventId: string; syncedAt: number };
type Config = DiscordPublicationConfig & { guildId: string; guildName: string };

export async function readSync(ctx: QueryCtx, eventId: EventId) {
  const read = (key: string) =>
    ctx.db
      .query('addonData')
      .withIndex('by_event_addon_key', q =>
        q.eq('eventId', eventId).eq('addonType', 'discord').eq('key', key)
      )
      .first();
  const [event, addon, entry, error, lease] = await Promise.all([
    ctx.db.get(eventId),
    ctx.db
      .query('eventAddonConfigs')
      .withIndex('by_event_addon', q =>
        q.eq('eventId', eventId).eq('addonType', 'discord')
      )
      .first(),
    read('discord-event'),
    read('discord-error'),
    read('discord-sync'),
  ]);
  const config = addon?.enabled ? (addon.config as Config) : null;
  const target = entry?.data as Target | undefined;
  const failure = error?.data as
    | { error: string; retrying?: boolean; uncertainGuildId?: string }
    | undefined;
  return { event, config, entry, target, error, failure, lease };
}

function publication({ event, config }: Awaited<ReturnType<typeof readSync>>) {
  if (!event?.chosenDateTime || !config) return null;
  const eventUrl = `${(process.env.SITE_URL || 'https://groupi.gg').replace(/\/$/, '')}/event/${event._id}`;
  return {
    guildId: config.guildId,
    ...buildDiscordPublication({ ...event, eventUrl }, config),
  };
}

const syncArgs = {
  deletion: v.optional(
    v.object({
      guildId: v.string(),
      discordEventId: v.optional(v.string()),
      organizerId: v.optional(v.id('persons')),
    })
  ),
  eventId: v.id('events'),
  attempt: v.optional(v.number()),
  retryId: v.optional(v.id('addonData')),
};

async function enqueue(
  ctx: MutationCtx,
  eventId: EventId,
  guildId: string,
  attempt = 0,
  retryId?: Id<'addonData'>
) {
  await ctx.scheduler.runAfter(
    attempt ? 5000 * 4 ** (attempt - 1) : 0,
    internal.discord.actions.createDiscordEvent,
    { eventId, guildId, attempt, retryId }
  );
}

// Serialize HTTP work per Event. A queued operation is a wake-up, never
// permission to publish the config or date captured by an older edit.
export const beginSync = internalMutation({
  args: syncArgs,
  returns: v.union(
    v.null(),
    v.object({
      leaseId: v.union(v.id('addonData'), v.null()),
      desired: v.union(
        v.null(),
        v.object({
          guildId: v.string(),
          name: v.string(),
          description: v.string(),
          location: v.string(),
          publicationMode: v.union(v.literal('full'), v.literal('limited')),
          chosenDateTime: v.union(v.number(), v.null()),
          chosenEndDateTime: v.union(v.number(), v.null()),
        })
      ),
      target: v.union(
        v.null(),
        v.object({
          guildId: v.string(),
          discordEventId: v.string(),
          syncedAt: v.optional(v.number()),
        })
      ),
      organizerId: v.optional(v.id('persons')),
      uncertainGuildId: v.optional(v.string()),
    })
  ),
  handler: async (ctx, { eventId, retryId, deletion }) => {
    const state = await readSync(ctx, eventId);
    if (!state.event)
      return deletion
        ? {
            leaseId: null,
            desired: null,
            target: deletion.discordEventId
              ? {
                  guildId: deletion.guildId,
                  discordEventId: deletion.discordEventId,
                }
              : null,
            organizerId: deletion.organizerId,
            uncertainGuildId: deletion.discordEventId
              ? undefined
              : deletion.guildId,
          }
        : null;
    if (retryId && state.error?._id !== retryId) return null;
    if (state.lease) {
      if (state.lease.createdAt > Date.now() - 120000) return null;
      await ctx.db.delete(state.lease._id);
    }
    const desired = publication(state);
    const target = state.target;
    const uncertainGuildId = state.failure?.uncertainGuildId;
    if (!desired && !target && !uncertainGuildId) {
      if (state.error) await ctx.db.delete(state.error._id);
      return null;
    }
    const now = Date.now();
    const leaseId = await ctx.db.insert('addonData', {
      eventId,
      addonType: 'discord',
      key: 'discord-sync',
      data: {},
      createdBy: state.event.creatorId,
      createdAt: now,
      updatedAt: now,
    });
    return {
      leaseId,
      desired,
      target: target ?? null,
      uncertainGuildId,
      organizerId: state.event.creatorId,
    };
  },
});

export const finishSync = internalMutation({
  returns: v.null(),
  args: {
    eventId: v.id('events'),
    leaseId: v.union(v.id('addonData'), v.null()),
    organizerId: v.optional(v.id('persons')),
    attempt: v.number(),
    snapshot: v.string(),
    guildId: v.string(),
    discordEventId: v.optional(v.string()),
    uncertain: v.boolean(),
    error: v.optional(v.string()),
  },
  handler: async (
    ctx,
    {
      eventId,
      leaseId,
      organizerId,
      attempt,
      snapshot,
      guildId,
      discordEventId,
      error,
      uncertain,
    }
  ) => {
    const state = await readSync(ctx, eventId);
    // Event teardown removes add-on data. The scheduled deletion carries
    // the last known remote ID until Discord acknowledges removal.
    if (!state.event) {
      if (!discordEventId && !uncertain) return;
      // A successful lookup or late POST starts a fresh deletion budget.
      const nextAttempt = error || uncertain ? attempt + 1 : 0;
      if (nextAttempt <= 3) {
        await ctx.scheduler.runAfter(
          nextAttempt ? 5000 * 4 ** attempt : 0,
          internal.discord.actions.deleteDiscordEvent,
          {
            eventId,
            guildId,
            discordEventId,
            organizerId,
            attempt: nextAttempt,
          }
        );
      } else if (organizerId && (await ctx.db.get(organizerId))) {
        await ctx.db.insert('notifications', {
          personId: organizerId,
          read: false,
          updatedAt: Date.now(),
          type: 'ADDON_AUTOMATION',
          discordSyncError: !discordEventId
            ? `A deleted Event may still be visible on Discord. Check Scheduled Events in server ${guildId} and remove the announcement manually.`
            : `A deleted Event may still be visible on Discord. Remove it manually at https://discord.com/events/${guildId}/${discordEventId}`,
        });
      }
      return;
    }
    if (state.lease?._id !== leaseId) return;
    await ctx.db.delete(leaseId);
    if (state.error) await ctx.db.delete(state.error._id);
    const now = Date.now();
    const base = {
      eventId,
      addonType: 'discord',
      createdBy: state.event.creatorId,
      createdAt: now,
      updatedAt: now,
    };
    const desired = publication(state);
    const changed =
      JSON.stringify(desired, Object.keys(desired ?? {}).sort()) !== snapshot;
    // An empty listing after a lost POST is inconclusive, even after disable.
    if (uncertain)
      error = `Discord could not confirm the announcement. Check Scheduled Events in server ${guildId} and retry sync.`;
    if (error) {
      const retrying = attempt < 3;
      const id = await ctx.db.insert('addonData', {
        ...base,
        key: 'discord-error',
        data: {
          error,
          retrying,
          guildId,
          occurredAt: now,
          ...(uncertain && { uncertainGuildId: guildId }),
        },
      });
      if (retrying) await enqueue(ctx, eventId, guildId, attempt + 1, id);
      else {
        const notificationId = await createNotification(ctx, {
          personId: state.event.creatorId,
          eventId,
          type: 'ADDON_AUTOMATION',
        });
        if (notificationId)
          await ctx.db.patch(notificationId, { discordSyncError: error });
      }
      return;
    }
    if (state.entry) await ctx.db.delete(state.entry._id);
    if (discordEventId)
      await ctx.db.insert('addonData', {
        ...base,
        key: 'discord-event',
        data: { guildId, discordEventId, syncedAt: now },
      });
    if (
      changed ||
      (state.failure?.uncertainGuildId && discordEventId) ||
      (!discordEventId && desired)
    )
      await enqueue(ctx, eventId, desired?.guildId ?? guildId);
  },
});

export const retryDiscordSync = mutation({
  args: { eventId: v.id('events') },
  returns: v.null(),
  handler: async (ctx, { eventId }) => {
    await requireEventRole(ctx, eventId, 'MODERATOR');
    const { config, target, error, failure } = await readSync(ctx, eventId);
    const guildId =
      target?.guildId ?? failure?.uncertainGuildId ?? config?.guildId;
    if (guildId && error) await enqueue(ctx, eventId, guildId, 0, error._id);
    return null;
  },
});
