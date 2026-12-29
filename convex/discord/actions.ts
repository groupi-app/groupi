'use node';

import { internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import { action, internalAction, type ActionCtx } from '../_generated/server';
import { v } from 'convex/values';
import { fetchDiscordUserApi } from './userApi';
import {
  partitionManageableGuilds,
  type DiscordGuild,
  type DiscordGuildWithPermissions,
  type GuildResult,
} from './permissions';

// Use require to avoid deep type instantiation errors with internal references
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-explicit-any
const internalApi: any = require('../_generated/api').internal;

const DISCORD_API_BASE = 'https://discord.com/api/v10';

const discordGuildValidator = v.object({
  id: v.string(),
  name: v.string(),
  icon: v.union(v.string(), v.null()),
});

/**
 * Get guilds available for the Discord addon.
 * Returns two lists:
 * - available: guilds where both user and bot are present (can select)
 * - invitable: guilds where user has MANAGE_GUILD but bot is not present (can invite bot)
 */
export const getAvailableGuilds = action({
  args: {},
  returns: v.object({
    available: v.array(discordGuildValidator),
    invitable: v.array(discordGuildValidator),
  }),
  handler: async (ctx): Promise<GuildResult> => {
    const empty: GuildResult = { available: [], invitable: [] };
    const botToken = process.env.DISCORD_BOT_TOKEN;
    if (!botToken) {
      console.error('[Discord] DISCORD_BOT_TOKEN not configured');
      return empty;
    }

    // Resolve the current user's linked Discord account without exposing tokens.
    const data = await ctx.runQuery(
      internalApi.accounts.queries.getAccountsForEnrichment,
      {}
    );

    if (!data.user) {
      return empty;
    }

    const discordAccount = data.accounts.find(
      (a: { providerId: string }) => a.providerId === 'discord'
    );

    if (!discordAccount) {
      return empty;
    }

    // Fetch user's guilds (includes permissions)
    const userGuildsRes = await fetchDiscordUserApi(
      ctx,
      discordAccount.accountId,
      '/users/@me/guilds'
    );

    if (!userGuildsRes.ok) {
      console.error(
        '[Discord] Failed to fetch user guilds:',
        userGuildsRes.status
      );
      return empty;
    }

    const userGuilds: DiscordGuildWithPermissions[] =
      await userGuildsRes.json();

    // Fetch bot's guilds
    const botGuildsRes = await fetch(`${DISCORD_API_BASE}/users/@me/guilds`, {
      headers: { Authorization: `Bot ${botToken}` },
    });

    if (!botGuildsRes.ok) {
      console.error(
        '[Discord] Failed to fetch bot guilds:',
        botGuildsRes.status
      );
      return empty;
    }

    const botGuilds: DiscordGuild[] = await botGuildsRes.json();
    const botGuildIds = new Set(botGuilds.map(g => g.id));

    const { available, invitable } = partitionManageableGuilds(
      userGuilds,
      botGuildIds
    );

    await ctx.runMutation(
      internalApi.discord.mutations.replaceGuildAuthorizations,
      {
        guilds: [
          ...available.map(guild => ({
            guildId: guild.id,
            guildName: guild.name,
            botInstalled: true,
          })),
          ...invitable.map(guild => ({
            guildId: guild.id,
            guildName: guild.name,
            botInstalled: false,
          })),
        ],
      }
    );

    return { available, invitable };
  },
});

async function withDiscordTimeout<T>(
  request: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    return await request(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

// Discord has no create idempotency key. After an ambiguous response,
// reconcile only the bot's own announcement, never a copied Groupi URL.
async function findAnnouncement(
  endpoint: string,
  eventId: Id<'events'>,
  token: string
): Promise<string | undefined> {
  const get = (url: string) =>
    withDiscordTimeout(async signal => {
      const response = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bot ${token}` },
        signal,
      });
      if (!response.ok) throw new Error();
      return response.json();
    });
  const [bot, events] = await Promise.all([
    get(`${DISCORD_API_BASE}/users/@me`),
    get(endpoint),
  ]);
  if (!bot.id || !Array.isArray(events)) throw new Error();
  const link = `${(process.env.SITE_URL || 'https://groupi.gg').replace(/\/$/, '')}/event/${eventId}`;
  return events.find(
    event =>
      event.creator_id === bot.id &&
      event.description?.endsWith(` on Groupi: ${link}`)
  )?.id;
}

const syncArgs = {
  eventId: v.id('events'),
  guildId: v.string(),
  attempt: v.optional(v.number()),
  retryId: v.optional(v.id('addonData')),
};
const existingArgs = { ...syncArgs, discordEventId: v.string() };

async function synchronize(
  ctx: ActionCtx,
  {
    eventId,
    attempt = 0,
    retryId,
  }: { eventId: Id<'events'>; attempt?: number; retryId?: Id<'addonData'> },
  deletion?: {
    guildId: string;
    discordEventId?: string;
    organizerId?: Id<'persons'>;
  }
): Promise<void> {
  const job = await ctx.runMutation(internal.discord.mutations.beginSync, {
    eventId,
    attempt,
    retryId,
    deletion,
  });
  if (!job) return;
  const { leaseId, desired, target, uncertainGuildId } = job;
  const guildId = uncertainGuildId ?? target?.guildId ?? desired!.guildId;
  const remove = desired?.guildId !== guildId;
  const method = remove ? 'DELETE' : target ? 'PATCH' : 'POST';
  const endpoint = `${DISCORD_API_BASE}/guilds/${guildId}/scheduled-events${target ? '/' + target.discordEventId : ''}`;
  const token = process.env.DISCORD_BOT_TOKEN;
  const body =
    desired && !remove
      ? {
          name: desired.name,
          description: desired.description,
          scheduled_start_time: new Date(desired.chosenDateTime!).toISOString(),
          scheduled_end_time: new Date(
            desired.chosenEndDateTime!
          ).toISOString(),
          entity_metadata: { location: desired.location },
          ...(!target && { privacy_level: 2, entity_type: 3 }),
        }
      : undefined;
  let discordEventId = target?.discordEventId;
  let error: string | undefined;
  let uncertain = Boolean(uncertainGuildId);
  try {
    if (!token) throw new Error();
    if (uncertainGuildId) {
      discordEventId = await findAnnouncement(endpoint, eventId, token);
      // A missing listing immediately after a lost POST may be temporary.
      uncertain = !discordEventId;
    } else {
      uncertain = method === 'POST';
      await withDiscordTimeout(async signal => {
        const response = await fetch(endpoint, {
          method,
          headers: {
            Authorization: `Bot ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
          signal,
        });
        if (
          target &&
          response.status === 404 &&
          (await response.json()).code === 10070
        ) {
          discordEventId = undefined;
        } else if (!response.ok) {
          uncertain = uncertain && response.status >= 500;
          throw new Error();
        } else if (remove) discordEventId = undefined;
        else if (!target) {
          const result = await response.json();
          if (typeof result.id !== 'string') throw new Error();
          discordEventId = result.id;
          uncertain = false;
        }
      });
    }
  } catch {
    error = `Discord could not ${remove ? 'delete' : target ? 'update' : 'create'} the announcement. Check the bot’s event permissions and retry.`;
  }
  await ctx.runMutation(internal.discord.mutations.finishSync, {
    eventId,
    leaseId,
    organizerId: job.organizerId,
    attempt,
    guildId,
    discordEventId,
    error,
    uncertain,
    snapshot: JSON.stringify(desired, Object.keys(desired ?? {}).sort()),
  });
}

export const createDiscordEvent = internalAction({
  args: syncArgs,
  handler: synchronize,
});
export const updateDiscordEvent = internalAction({
  args: existingArgs,
  handler: synchronize,
});
export const deleteDiscordEvent = internalAction({
  args: {
    ...syncArgs,
    discordEventId: v.optional(v.string()),
    organizerId: v.optional(v.id('persons')),
  },
  handler: (ctx, args): Promise<void> =>
    synchronize(ctx, args, {
      guildId: args.guildId,
      discordEventId: args.discordEventId,
      organizerId: args.organizerId,
    }),
});
