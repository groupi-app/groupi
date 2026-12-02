'use node';
import {
  memberCapabilities,
  hasPermissions,
  DISCORD_PERMISSIONS,
} from './permissions';
import { action, type ActionCtx } from '../_generated/server';
import { internal, api } from '../_generated/api';
import { ConvexError, v, type Infer } from 'convex/values';
import { fetchDiscordUserApi } from '../discord/userApi';
import { hasManageGuildPermission } from '../discord/permissions';
import { mode, connection } from './contracts';
type Role = {
  id: string;
  name: string;
  permissions: string;
  position: number;
  managed?: boolean;
};
import { MEMBER_PERMISSIONS, roleAbove } from './permissions';
import { discordBot } from './provider';

/** Build only Discord's fixed public CDN path from verified provider metadata.
 * Existing records remain iconless until a metadata refresh or fresh setup.
 */
function verifiedGuildIconUrl(guildId: string, icon: unknown) {
  if (
    !/^[0-9]{1,20}$/.test(guildId) ||
    typeof icon !== 'string' ||
    !/^(?:a_)?[a-fA-F0-9]{32}$/.test(icon)
  )
    return undefined;
  return `https://cdn.discordapp.com/icons/${guildId}/${icon}.png?size=128`;
}

async function manageableGuild(ctx: ActionCtx, guildId: string) {
  const data = await ctx.runQuery(
    internal.accounts.queries.getAccountsForEnrichment,
    {}
  );
  const account = data.accounts.find(a => a.providerId === 'discord');
  if (!account)
    throw new Error(
      'Link a Discord account before configuring this connection.'
    );
  const guildResponse = await fetchDiscordUserApi(
    ctx,
    account.accountId,
    '/users/@me/guilds'
  );
  if (!guildResponse.ok)
    throw new Error(
      'Discord server authorization failed. Relink Discord and try again.'
    );
  const guilds: {
    id: string;
    name: string;
    icon?: string | null;
    permissions: string;
    owner?: boolean;
  }[] = await guildResponse.json();
  const guild = guilds.find(g => g.id === guildId);
  if (
    !guild ||
    (!guild.owner &&
      (BigInt(guild.permissions) & 8n) === 0n &&
      !hasManageGuildPermission(guild.permissions))
  )
    throw new Error('Discord Manage Server authority is required.');
  return { ...guild, accountId: account.accountId };
}

function setupBot(ctx: ActionCtx) {
  return async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const response = await discordBot(ctx, path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
      },
    });
    if (!response.ok)
      throw new Error(
        `Discord bot access failed (${response.status}). Check installation and permissions.`
      );
    return response.json();
  };
}

async function setupRoles(ctx: ActionCtx, guildId: string) {
  const bot = setupBot(ctx);
  const [me, roles] = await Promise.all([
    bot<{ id: string }>('/users/@me'),
    bot<Role[]>(`/guilds/${guildId}/roles`),
  ]);
  const member = await bot<{ roles: string[] }>(
    `/guilds/${guildId}/members/${me.id}`
  );
  return { roles, bot: memberCapabilities(roles, member.roles, guildId) };
}

function canAdoptRole(role: Role, botRoles: Role[], guildId: string) {
  return (
    !role.managed &&
    role.id !== guildId &&
    botRoles.some(botRole => roleAbove(botRole, role, guildId)) &&
    (BigInt(role.permissions) & ~MEMBER_PERMISSIONS) === 0n
  );
}

const landingChannelTypes = new Set([0, 5]);
const viewChannel = 1n << 10n;
type LandingChannel = {
  id: string;
  name: string;
  guild_id?: string;
  type: number;
  permission_overwrites?: {
    id: string;
    type: 0 | 1;
    allow: string;
    deny: string;
  }[];
};

type ManageableGuild = Awaited<ReturnType<typeof manageableGuild>>;
type GuildMemberRoles = { roles: string[] };

function isGuildAdministrator(guild: ManageableGuild) {
  return (
    guild.owner ||
    hasPermissions(BigInt(guild.permissions), DISCORD_PERMISSIONS.administrator)
  );
}

function channelViewer(
  guild: ManageableGuild,
  roles: Role[],
  member: GuildMemberRoles
) {
  return {
    id: guild.accountId,
    roles: member.roles,
    permissions: memberCapabilities(roles, member.roles, guild.id).permissions,
  };
}

function canViewChannel(
  channel: LandingChannel,
  guildId: string,
  user: { id: string; roles: string[]; permissions: bigint }
) {
  const overwrites = channel.permission_overwrites;
  if (!overwrites) return false;
  let permissions = user.permissions;
  const everyone = overwrites.find(
    overwrite => overwrite.type === 0 && overwrite.id === guildId
  );
  if (everyone)
    permissions =
      (permissions & ~BigInt(everyone.deny)) | BigInt(everyone.allow);
  let roleDeny = 0n;
  let roleAllow = 0n;
  for (const overwrite of overwrites) {
    if (overwrite.type === 0 && user.roles.includes(overwrite.id)) {
      roleDeny |= BigInt(overwrite.deny);
      roleAllow |= BigInt(overwrite.allow);
    }
  }
  permissions = (permissions & ~roleDeny) | roleAllow;
  const member = overwrites.find(
    overwrite => overwrite.type === 1 && overwrite.id === user.id
  );
  if (member)
    permissions = (permissions & ~BigInt(member.deny)) | BigInt(member.allow);
  return hasPermissions(permissions, viewChannel);
}

const namedOption = v.object({ id: v.string(), name: v.string() });
const setupOptions = v.object({
  channels: v.array(namedOption),
  roles: v.array(namedOption),
});

export const listSetupOptions = action({
  args: { groupId: v.id('groups'), guildId: v.string() },
  returns: setupOptions,
  handler: async (
    ctx,
    { groupId, guildId }
  ): Promise<Infer<typeof setupOptions>> => {
    await ctx.runQuery(internal.groupDiscord.queries.managerContext, {
      groupId,
    });
    const guild = await manageableGuild(ctx, guildId);
    const bot = setupBot(ctx);
    try {
      const administrator = isGuildAdministrator(guild);
      const [channels, hierarchy, member] = await Promise.all([
        bot<LandingChannel[]>(`/guilds/${guildId}/channels`),
        setupRoles(ctx, guildId),
        administrator
          ? null
          : bot<GuildMemberRoles>(
              `/guilds/${guildId}/members/${guild.accountId}`
            ),
      ]);
      const requestingMember =
        member && channelViewer(guild, hierarchy.roles, member);

      await ctx.runQuery(internal.groupDiscord.queries.managerContext, {
        groupId,
      });

      // Discord's channel listing applies the bot's access. Also apply the
      // requesting person's channel overwrites before exposing channel names.
      return {
        channels: channels
          .filter(
            channel =>
              landingChannelTypes.has(channel.type) &&
              (channel.guild_id === undefined ||
                channel.guild_id === guildId) &&
              (administrator ||
                (requestingMember &&
                  canViewChannel(channel, guildId, requestingMember)))
          )
          .map(({ id, name }) => ({ id, name })),
        roles: hasPermissions(
          hierarchy.bot.permissions,
          DISCORD_PERMISSIONS.manageRoles
        )
          ? hierarchy.roles
              .filter(role => canAdoptRole(role, hierarchy.bot.roles, guildId))
              .map(({ id, name }) => ({ id, name }))
          : [],
      };
    } catch {
      throw new ConvexError(
        'Could not load channels and roles. Check the bot installation or try again.'
      );
    }
  },
});

export const configure = action({
  args: {
    groupId: v.id('groups'),
    guildId: v.string(),
    mode: v.optional(mode),
    roleId: v.optional(v.string()),
    landingChannelId: v.optional(v.string()),
  },
  returns: connection,
  handler: async (ctx, args): Promise<Infer<typeof connection>> => {
    const manager = await ctx.runQuery(
      internal.groupDiscord.queries.managerContext,
      { groupId: args.groupId }
    );
    const guild = await manageableGuild(ctx, args.guildId);
    const bot = setupBot(ctx);
    const {
      roles,
      bot: { roles: botRoles, permissions },
    } = await setupRoles(ctx, args.guildId);
    if (!hasPermissions(permissions, DISCORD_PERMISSIONS.auditLog))
      throw new Error(
        'Bot needs View Audit Log permission to observe Discord moderation.'
      );
    if (!hasPermissions(permissions, DISCORD_PERMISSIONS.createInvite))
      throw new Error(
        'Bot needs Create Instant Invite permission for explicit member connections.'
      );
    const required =
      args.mode === 'membership'
        ? DISCORD_PERMISSIONS.kick | DISCORD_PERMISSIONS.ban
        : DISCORD_PERMISSIONS.manageRoles;
    if (!hasPermissions(permissions, required))
      throw new Error(
        args.mode === 'membership'
          ? 'Bot needs Kick Members and Ban Members permissions.'
          : 'Bot needs Manage Roles permission.'
      );
    const highest = Math.max(...botRoles.map(r => r.position));
    if (highest <= 0)
      throw new Error('Move the bot role above the managed member roles.');
    let role = args.roleId ? roles.find(r => r.id === args.roleId) : undefined;
    if (args.mode === 'membership' && args.roleId)
      throw new Error('Server membership mode does not use a managed role.');
    if (args.roleId && (!role || !canAdoptRole(role, botRoles, args.guildId)))
      throw new Error(
        'Choose a dedicated ordinary-member role below the bot role, without staff permissions.'
      );
    if (args.landingChannelId) {
      const channel = await bot<LandingChannel>(
        `/channels/${args.landingChannelId}`
      );
      if (
        channel.guild_id !== args.guildId ||
        !landingChannelTypes.has(channel.type)
      )
        throw new Error(
          'Choose a text landing channel in the selected Discord server.'
        );

      if (!isGuildAdministrator(guild)) {
        const current = await ctx.runQuery(
          api.groupDiscord.queries.getConnection,
          {
            groupId: args.groupId,
          }
        );
        const keepsSavedChannel =
          current?.guildId === args.guildId &&
          current.landingChannelId === args.landingChannelId;
        if (!keepsSavedChannel) {
          const member = await bot<GuildMemberRoles>(
            `/guilds/${args.guildId}/members/${guild.accountId}`
          );
          if (
            !canViewChannel(
              channel,
              args.guildId,
              channelViewer(guild, roles, member)
            )
          )
            throw new ConvexError(
              'Choose a landing channel your linked Discord account can view.'
            );
        }
      }
    }
    const reservation = await ctx.runMutation(
      internal.groupDiscord.mutations.reserve,
      {
        ...args,
        mode: args.mode ?? 'role',
        guildName: guild.name,
        guildIconUrl: verifiedGuildIconUrl(guild.id, guild.icon),
      }
    );
    try {
      if ((args.mode ?? 'role') === 'role' && !role)
        role = await bot<Role>(`/guilds/${args.guildId}/roles`, {
          method: 'POST',
          body: JSON.stringify({
            name: manager.groupName,
            permissions: '0',
            hoist: false,
            mentionable: false,
          }),
        });
      if (
        (args.mode ?? 'role') === 'role' &&
        (!role ||
          typeof role.id !== 'string' ||
          typeof role.name !== 'string' ||
          !canAdoptRole(role, botRoles, args.guildId))
      )
        throw new Error(
          'Discord role creation returned an unsuitable role. Contact Discord staff before retrying.'
        );
      await ctx.runMutation(internal.groupDiscord.mutations.complete, {
        ...reservation,
        roleId: role?.id,
        roleName: role?.name,
      });
    } catch (error) {
      await ctx.runMutation(internal.groupDiscord.mutations.fail, {
        ...reservation,
        error: error instanceof Error ? error.message : 'Discord setup failed.',
        provisionedRoleId:
          !args.roleId && typeof role?.id === 'string' ? role.id : undefined,
      });
      throw error;
    }
    const result = await ctx.runQuery(api.groupDiscord.queries.getConnection, {
      groupId: args.groupId,
    });
    if (!result) throw new Error('Discord connection was retired.');
    return result;
  },
});

/** Refresh display metadata only; fresh two-sided authority never changes managed access. */
export const refreshMetadata = action({
  args: { groupId: v.id('groups') },
  returns: v.null(),
  handler: async (ctx, { groupId }): Promise<null> => {
    const current = await ctx.runQuery(api.groupDiscord.queries.getConnection, {
      groupId,
    });
    if (!current || current.status !== 'active')
      throw new Error(
        'An active Discord connection is required to refresh server details.'
      );
    const guild = await manageableGuild(ctx, current.guildId);
    return ctx.runMutation(internal.groupDiscord.mutations.refreshMetadata, {
      groupId,
      guildId: current.guildId,
      generation: current.generation,
      guildName: guild.name,
      guildIconUrl: verifiedGuildIconUrl(guild.id, guild.icon),
    });
  },
});
