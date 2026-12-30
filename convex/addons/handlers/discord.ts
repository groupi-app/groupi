import type { TrustedAddonContext } from '../context';
import { defineAddonHandler } from '../define';
import { ADDON_TYPES } from '../types';

// Use require to avoid deep type instantiation errors with internal references
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-explicit-any
const internalApi: any = require('../../_generated/api').internal;

interface DiscordConfig {
  guildId: string;
  guildName: string;
}

function isValidDiscordConfig(config: unknown): config is DiscordConfig {
  if (typeof config !== 'object' || config === null) return false;
  const c = config as Record<string, unknown>;
  return (
    typeof c.guildId === 'string' &&
    c.guildId.length > 0 &&
    typeof c.guildName === 'string' &&
    c.guildName.trim().length > 0 &&
    (c.roleIds === undefined ||
      (Array.isArray(c.roleIds) &&
        c.roleIds.length <= 250 &&
        c.roleIds.every(
          id =>
            typeof id === 'string' && /^\d{1,20}$/.test(id) && id !== c.guildId
        ) &&
        new Set(c.roleIds).size === c.roleIds.length)) &&
    (c.admissionEnabled === undefined ||
      typeof c.admissionEnabled === 'boolean') &&
    (c.admissionMode === undefined ||
      c.admissionMode === 'direct' ||
      c.admissionMode === 'approval') &&
    (c.publicationMode === undefined ||
      c.publicationMode === 'limited' ||
      c.publicationMode === 'full')
  );
}

async function eligibilityChanged(ctx: TrustedAddonContext) {
  const { rawCtx, eventId } = ctx;
  const row = await rawCtx.db
    .query('eventAddonConfigs')
    .withIndex('by_event_addon', q =>
      q.eq('eventId', eventId).eq('addonType', 'discord')
    )
    .unique();
  if (!row) return;
  await rawCtx.db.patch(row._id, {
    discordRevision: (row.discordRevision ?? 0) + 1,
    discordSuspension: undefined,
  });
  const pending = await rawCtx.db
    .query('eventApplications')
    .withIndex('by_event_status', q =>
      q.eq('eventId', eventId).eq('status', 'PENDING')
    )
    .first();
  if (pending)
    await rawCtx.scheduler.runAfter(
      0,
      internalApi.discord.admission.queueReviews,
      { eventId, cursor: null }
    );
}

export const discordHandler = defineAddonHandler({
  type: ADDON_TYPES.DISCORD,
  trusted: true,

  validateConfig: isValidDiscordConfig,

  onEnabled: async (ctx, config) => {
    if (!isValidDiscordConfig(config)) return;

    await eligibilityChanged(ctx);
    // Only create Discord event if a date is already chosen
    const event = await ctx.getEvent();
    if (!event?.chosenDateTime) return;

    await ctx.rawCtx.scheduler.runAfter(
      0,
      internalApi.discord.actions.createDiscordEvent,
      { guildId: config.guildId, eventId: ctx.eventId }
    );
  },

  onDisabled: async ctx => {
    await eligibilityChanged(ctx);
    const discordData = await ctx.getAddonDataByKey('discord-event');
    if (discordData) {
      const data = discordData.data as {
        discordEventId: string;
        guildId: string;
      };
      await ctx.rawCtx.scheduler.runAfter(
        0,
        internalApi.discord.actions.deleteDiscordEvent,
        {
          guildId: data.guildId,
          discordEventId: data.discordEventId,
          eventId: ctx.eventId,
        }
      );
    } else {
      await reconcileFailedCreate(ctx);
    }
  },

  onConfigUpdated: async (ctx, oldConfig, newConfig) => {
    if (!isValidDiscordConfig(oldConfig) || !isValidDiscordConfig(newConfig))
      return;

    await eligibilityChanged(ctx);
    // If guild changed, delete old event and create new one
    if (oldConfig.guildId !== newConfig.guildId) {
      const discordData = await ctx.getAddonDataByKey('discord-event');
      if (discordData) {
        const data = discordData.data as {
          discordEventId: string;
          guildId: string;
        };
        await ctx.rawCtx.scheduler.runAfter(
          0,
          internalApi.discord.actions.deleteDiscordEvent,
          {
            guildId: data.guildId,
            discordEventId: data.discordEventId,
            eventId: ctx.eventId,
          }
        );
      }
    }
    // Reconcile publication privacy changes even when the server is unchanged.
    const event = await ctx.getEvent();
    if (event?.chosenDateTime) {
      await ctx.rawCtx.scheduler.runAfter(
        0,
        internalApi.discord.actions.createDiscordEvent,
        { guildId: newConfig.guildId, eventId: ctx.eventId }
      );
    }
  },

  onDateChosen: async (ctx, _chosenDateTime, config) => {
    if (!isValidDiscordConfig(config)) return;

    const discordData = await ctx.getAddonDataByKey('discord-event');
    if (discordData) {
      const data = discordData.data as {
        discordEventId: string;
        guildId: string;
      };
      // Update existing Discord event with new date
      await ctx.rawCtx.scheduler.runAfter(
        0,
        internalApi.discord.actions.updateDiscordEvent,
        {
          guildId: data.guildId,
          discordEventId: data.discordEventId,
          eventId: ctx.eventId,
        }
      );
    } else {
      // Create Discord event now that we have a date
      await ctx.rawCtx.scheduler.runAfter(
        0,
        internalApi.discord.actions.createDiscordEvent,
        { guildId: config.guildId, eventId: ctx.eventId }
      );
    }
  },

  onDateReset: async (ctx, _config) => {
    // Can't have a Discord scheduled event without a date
    const discordData = await ctx.getAddonDataByKey('discord-event');
    if (discordData) {
      const data = discordData.data as {
        discordEventId: string;
        guildId: string;
      };
      await ctx.rawCtx.scheduler.runAfter(
        0,
        internalApi.discord.actions.deleteDiscordEvent,
        {
          guildId: data.guildId,
          discordEventId: data.discordEventId,
          eventId: ctx.eventId,
        }
      );
    } else {
      await reconcileFailedCreate(ctx);
    }
  },

  onEventUpdated: async (ctx, _config) => {
    const discordData = await ctx.getAddonDataByKey('discord-event');
    if (discordData) {
      const data = discordData.data as {
        discordEventId: string;
        guildId: string;
      };
      await ctx.rawCtx.scheduler.runAfter(
        0,
        internalApi.discord.actions.updateDiscordEvent,
        {
          guildId: data.guildId,
          discordEventId: data.discordEventId,
          eventId: ctx.eventId,
        }
      );
    }
  },

  onEventDeleted: async ctx => {
    const entry = await ctx.getAddonDataByKey('discord-event');
    const failure = await ctx.getAddonDataByKey('discord-error');
    const target = entry?.data as
      | { guildId: string; discordEventId: string }
      | undefined;
    const uncertain = failure?.data as
      | { uncertainGuildId?: string }
      | undefined;
    const guildId = target?.guildId ?? uncertain?.uncertainGuildId;
    if (guildId) {
      await ctx.rawCtx.scheduler.runAfter(
        0,
        internalApi.discord.actions.deleteDiscordEvent,
        {
          guildId,
          discordEventId: target?.discordEventId,
          eventId: ctx.eventId,
          organizerId: (await ctx.rawCtx.db.get(ctx.eventId))?.creatorId,
        }
      );
    }
    // Clear all addon data
    await ctx.deleteAllAddonData();
  },
});

// A create may have reached Discord even if Groupi never received its ID.
async function reconcileFailedCreate(
  ctx: import('../context').TrustedAddonContext
) {
  const failure = await ctx.getAddonDataByKey('discord-error');
  if (!failure) return;
  const { guildId } = failure.data as { guildId?: string };
  await ctx.rawCtx.scheduler.runAfter(
    0,
    internalApi.discord.actions.createDiscordEvent,
    {
      eventId: ctx.eventId,
      guildId: guildId ?? '',
    }
  );
}
