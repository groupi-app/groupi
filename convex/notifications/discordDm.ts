import { deliveryCaptureConfig } from '../deliveryCapture/config';
import type { ActionCtx } from '../_generated/server';
import { captureDelivery } from '../deliveryCapture/adapter';
import {
  classifyEventLifecycle,
  isDateOptionPassed,
} from '@groupi/shared/utils';
import { makeFunctionReference } from 'convex/server';
import { ConvexError, v, type ObjectType } from 'convex/values';
import { components } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import type { Doc as AuthDoc } from '../betterAuth/_generated/dataModel';
import {
  action,
  internalMutation,
  internalAction,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from '../_generated/server';
import { requireAuth } from '../auth';
import { getEventMembershipForPerson } from '../auth';
import { discordAvailabilityActionRow } from '../discordInteractions/availabilityControls';
import {
  discordRsvpActionRow,
  rsvpDateKey,
} from '../discordInteractions/rsvpControls';
import { isDiscordDmType } from '../../packages/shared/src/notifications/discordDm';

const defaultTypes = [
  'EVENT_REMINDER',
  'DATE_CHOSEN',
  'DATE_CHANGED',
  'DATE_RESET',
] as const;

const notificationType = v.union(
  v.literal('EVENT_REMINDER'),
  v.literal('DATE_CHOSEN'),
  v.literal('DATE_CHANGED'),
  v.literal('DATE_RESET'),
  v.literal('EVENT_EDITED'),
  v.literal('NEW_POST'),
  v.literal('NEW_REPLY'),
  v.literal('USER_MENTIONED')
);

const selectionArgs = {
  linkedAccountId: v.string(),
  types: v.array(notificationType),
};

async function getDiscordAccounts(ctx: QueryCtx | MutationCtx, userId: string) {
  const result = await ctx.runQuery(components.betterAuth.adapter.findMany, {
    model: 'account',
    where: [
      { field: 'userId', operator: 'eq', value: userId },
      { field: 'providerId', operator: 'eq', value: 'discord' },
    ],
    paginationOpts: { cursor: null, numItems: 100 },
  });
  const accounts: AuthDoc<'account'>[] = result.page;
  return accounts
    .filter(account => /^\d{1,20}$/.test(account.accountId))
    .map(account => ({
      id: String(account._id),
      discordUserId: account.accountId,
    }));
}

async function getMethod(ctx: QueryCtx | MutationCtx, personId: Id<'persons'>) {
  const settings = await ctx.db
    .query('personSettings')
    .withIndex('by_person', q => q.eq('personId', personId))
    .unique();
  const method = settings
    ? await ctx.db
        .query('notificationMethods')
        .withIndex('by_settings_type', q =>
          q.eq('settingsId', settings._id).eq('type', 'DISCORD_DM')
        )
        .unique()
    : null;
  return { settings, method };
}

async function getTypes(
  ctx: QueryCtx | MutationCtx,
  methodId: Id<'notificationMethods'>
) {
  const settings = await ctx.db
    .query('notificationSettings')
    .withIndex('by_method', q => q.eq('methodId', methodId))
    .collect();
  return settings
    .filter(setting => setting.enabled)
    .map(setting => setting.notificationType)
    .filter(isDiscordDmType);
}

async function saveTypes(
  ctx: MutationCtx,
  methodId: Id<'notificationMethods'>,
  types: (typeof notificationType)['type'][]
) {
  const previous = await ctx.db
    .query('notificationSettings')
    .withIndex('by_method', q => q.eq('methodId', methodId))
    .collect();
  const selected = new Set(types);
  for (const setting of previous) {
    const type = types.find(type => type === setting.notificationType);
    if (type === undefined) await ctx.db.delete(setting._id);
    else selected.delete(type);
  }
  for (const type of selected) {
    await ctx.db.insert('notificationSettings', {
      methodId,
      notificationType: type,
      enabled: true,
      updatedAt: Date.now(),
    });
  }
}

export const getSettings = query({
  args: {},
  handler: async ctx => {
    const { person } = await requireAuth(ctx);
    const [{ method }, accounts] = await Promise.all([
      getMethod(ctx, person._id),
      getDiscordAccounts(ctx, person.userId),
    ]);
    const destination = accounts.find(
      account =>
        account.id === method?.discordDm?.linkedAccountId &&
        account.discordUserId === method?.value
    );
    const status = destination ? (method?.discordDm?.status ?? 'off') : 'off';
    return {
      accounts,
      linkedAccountId: destination?.id,
      status,
      types: method ? await getTypes(ctx, method._id) : [...defaultTypes],
    };
  },
});

export const beginTest = internalMutation({
  args: selectionArgs,
  handler: async (ctx, { linkedAccountId, types }) => {
    const { person } = await requireAuth(ctx);
    const accounts = await getDiscordAccounts(ctx, person.userId);
    const account = accounts.find(account => account.id === linkedAccountId);
    if (!account)
      throw new ConvexError('Link the Discord account you want to use first.');
    if (!types.length || types.length > notificationType.members.length)
      throw new ConvexError('Choose at least one notification type.');
    const { settings, method } = await getMethod(ctx, person._id);
    const settingsId =
      settings?._id ??
      (await ctx.db.insert('personSettings', {
        personId: person._id,
        updatedAt: Date.now(),
      }));
    const generation = crypto.randomUUID();
    const recovering =
      method?.discordDm?.status === 'paused' &&
      method.discordDm.linkedAccountId === linkedAccountId &&
      method.value === account.discordUserId;
    const patch = {
      enabled: false,
      value: account.discordUserId,
      discordDm: {
        linkedAccountId,
        generation,
        status: recovering ? ('paused' as const) : ('testing' as const),
      },
      updatedAt: Date.now(),
    };
    const methodId =
      method?._id ??
      (await ctx.db.insert('notificationMethods', {
        settingsId,
        type: 'DISCORD_DM',
        ...patch,
      }));
    if (method) await ctx.db.patch(methodId, patch);
    await saveTypes(ctx, methodId, types);
    return { methodId, generation, discordUserId: account.discordUserId };
  },
});

const finishArgs = {
  methodId: v.id('notificationMethods'),
  generation: v.string(),
  status: v.union(
    v.literal('active'),
    v.literal('failed'),
    v.literal('paused')
  ),
  channelId: v.optional(v.string()),
};

export const finishDelivery = internalMutation({
  args: finishArgs,
  handler: async (ctx, { methodId, generation, status, channelId }) => {
    const method = await ctx.db.get(methodId);
    if (method?.discordDm?.generation !== generation) return false;
    const currentStatus = method.discordDm.status;
    const canFinish =
      status === 'paused'
        ? currentStatus === 'active'
        : currentStatus === 'testing' || currentStatus === 'paused';
    if (!canFinish) return false;
    const settings = await ctx.db.get(method.settingsId);
    const person = settings && (await ctx.db.get(settings.personId));
    if (!person) return false;
    if (status === 'active') {
      if (!channelId) return false;
      const accounts = await getDiscordAccounts(ctx, person.userId);
      if (
        !accounts.some(
          account =>
            account.id === method.discordDm?.linkedAccountId &&
            account.discordUserId === method.value
        )
      )
        return false;
    }
    await ctx.db.patch(methodId, {
      enabled: status === 'active',
      discordDm: {
        ...method.discordDm,
        status:
          status === 'failed' && currentStatus === 'paused' ? 'paused' : status,
        channelId,
      },
      updatedAt: Date.now(),
    });
    return true;
  },
});

export const saveTypesForDelivery = mutation({
  args: selectionArgs,
  handler: async (ctx, { linkedAccountId, types }) => {
    const { person } = await requireAuth(ctx);
    const { method } = await getMethod(ctx, person._id);
    const accounts = await getDiscordAccounts(ctx, person.userId);
    if (
      !method?.discordDm ||
      !method.enabled ||
      method.discordDm.linkedAccountId !== linkedAccountId ||
      !accounts.some(
        account =>
          account.id === linkedAccountId &&
          account.discordUserId === method.value
      )
    ) {
      throw new ConvexError(
        'Send a new test message to this Discord account first.'
      );
    }
    if (!types.length || types.length > notificationType.members.length)
      throw new ConvexError('Choose at least one notification type.');
    await saveTypes(ctx, method._id, types);
  },
});

export const disableDelivery = mutation({
  args: {},
  handler: async ctx => {
    const { person } = await requireAuth(ctx);
    const { method } = await getMethod(ctx, person._id);
    if (method?.discordDm)
      await ctx.db.patch(method._id, {
        enabled: false,
        discordDm: {
          ...method.discordDm,
          generation: crypto.randomUUID(),
          status: 'off',
        },
        updatedAt: Date.now(),
      });
  },
});

type ProviderResult = 'sent' | 'refused' | { retryAfterMs: number } | 'failed';

async function discordPost(path: string, body: object) {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    return await fetch(`https://discord.com/api/v10${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bot ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function classify(response: Response): Promise<ProviderResult> {
  if (response.ok) return 'sent';
  if (response.status === 403) return 'refused';
  if (response.status === 404) {
    const { code } = await response.json().catch(() => ({}));
    return code === 10003 || code === 10013 ? 'refused' : 'failed';
  }
  if (response.status === 429) {
    const { retry_after: retryAfter } = await response.json().catch(() => ({}));
    const seconds =
      retryAfter ??
      Number.parseFloat(response.headers.get('Retry-After') ?? '');
    return {
      retryAfterMs:
        typeof seconds === 'number' && Number.isFinite(seconds)
          ? Math.max(1000, seconds * 1000)
          : 5000,
    };
  }
  if (response.status >= 500) return { retryAfterMs: 5000 };
  return 'failed';
}

async function openChannel(
  discordUserId: string
): Promise<{ id: string } | Exclude<ProviderResult, 'sent'>> {
  if (deliveryCaptureConfig()) return { id: discordUserId };
  const response = await discordPost('/users/@me/channels', {
    recipient_id: discordUserId,
  });
  if (!response) return 'failed';
  const result = await classify(response);
  if (result !== 'sent') return result;
  const { id } = await response.json();
  return typeof id === 'string' && /^\d{1,20}$/.test(id) ? { id } : 'failed';
}

function manageButton() {
  const site = process.env.SITE_URL ?? 'https://groupi.gg';
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 5,
          label: 'Manage notifications',
          url: new URL('/settings/notifications', site).href,
        },
      ],
    },
  ];
}

async function sendMessage(
  ctx: ActionCtx,
  channelId: string,
  content: string,
  nonce: string,
  actionRow?: DeliveryActionRow
) {
  const message = {
    content,
    allowed_mentions: { parse: [] },
    flags: 4, // Suppress link previews for private Event URLs.
    components: [...manageButton(), ...(actionRow ? [actionRow] : [])],
    nonce,
    enforce_nonce: true,
  };
  const captured = await captureDelivery(ctx, {
    channel: 'discord',
    recipient: channelId,
    message: JSON.stringify(message),
  });
  if (captured !== null) return captured ? 'sent' : 'failed';
  const response = await discordPost(
    `/channels/${channelId}/messages`,
    message
  );
  return response ? classify(response) : 'failed';
}

type Setup = {
  methodId: Id<'notificationMethods'>;
  generation: string;
  discordUserId: string;
};
const begin = makeFunctionReference<
  'mutation',
  ObjectType<typeof selectionArgs>,
  Setup
>('notifications/discordDm:beginTest');
const finish = makeFunctionReference<
  'mutation',
  ObjectType<typeof finishArgs>,
  boolean
>('notifications/discordDm:finishDelivery');

export const testDelivery = action({
  args: selectionArgs,
  handler: async (ctx, args) => {
    const { methodId, generation, discordUserId } = await ctx.runMutation(
      begin,
      args
    );
    let channelId: string | undefined;
    try {
      const channel = await openChannel(discordUserId);
      if (typeof channel === 'object' && 'id' in channel) {
        const result = await sendMessage(
          ctx,
          channel.id,
          'This is a test message from Groupi. Your selected notifications will arrive here.',
          generation.slice(0, 25)
        );
        if (result === 'sent') channelId = channel.id;
      }
    } catch {
      channelId = undefined;
    }
    const saved = await ctx.runMutation(finish, {
      methodId,
      generation,
      status: channelId ? 'active' : 'failed',
      channelId,
    });
    return { success: !!channelId && saved };
  },
});

const deliveryArgs = {
  notificationId: v.id('notifications'),
  generation: v.string(),
  confirmedDateKey: v.optional(v.string()),
  dateRescheduled: v.optional(v.boolean()),
};
const deliveryLifetimeMs = 5 * 60_000;

const dmSummaries: Record<(typeof notificationType)['type'], string> = {
  EVENT_REMINDER: 'is starting soon',
  DATE_CHOSEN: 'has a confirmed date',
  DATE_CHANGED: 'has updated date options',
  DATE_RESET: 'is open for date voting again',
  EVENT_EDITED: 'was updated',
  NEW_POST: 'has a new post',
  NEW_REPLY: 'has a new reply',
  USER_MENTIONED: 'has a mention for you',
};

async function isTypeEnabled(
  ctx: QueryCtx | MutationCtx,
  methodId: Id<'notificationMethods'>,
  type: keyof typeof dmSummaries,
  queuedAt?: number
) {
  const setting = await ctx.db
    .query('notificationSettings')
    .withIndex('by_type_method', q =>
      q.eq('notificationType', type).eq('methodId', methodId)
    )
    .unique();
  return (
    setting?.enabled === true &&
    (queuedAt === undefined || setting._creationTime <= queuedAt)
  );
}

type DeliveryJob = ObjectType<typeof deliveryArgs> & { attempt: number };
const deliver = makeFunctionReference<'action', DeliveryJob, null>(
  'notifications/discordDm:deliverNotification'
);

export async function scheduleDiscordDm(
  ctx: MutationCtx,
  notificationId: Id<'notifications'>,
  data: { personId: Id<'persons'>; eventId?: Id<'events'>; type: string },
  dateRescheduled?: boolean
) {
  if (!data.eventId || !isDiscordDmType(data.type)) return;
  const type = dateRescheduled ? 'DATE_CHANGED' : data.type;
  const { method } = await getMethod(ctx, data.personId);
  if (
    !method?.enabled ||
    method.discordDm?.status !== 'active' ||
    !(await isTypeEnabled(ctx, method._id, type))
  )
    return;
  const event =
    data.type === 'DATE_CHOSEN' ? await ctx.db.get(data.eventId) : undefined;
  const confirmedDateKey =
    event?.chosenDateTime === undefined
      ? undefined
      : rsvpDateKey(event.chosenDateTime, event.chosenEndDateTime);
  await ctx.scheduler.runAfter(0, deliver, {
    notificationId,
    confirmedDateKey,
    dateRescheduled,
    generation: method.discordDm.generation,
    attempt: 0,
  });
}

type DeliveryActionRow = ReturnType<
  typeof discordRsvpActionRow | typeof discordAvailabilityActionRow
>;

type DeliveryTarget = {
  channelId: string;
  methodId: Id<'notificationMethods'>;
  content: string;
  expiresAt: number;
  actionRow?: DeliveryActionRow;
};

const resolveArgs = { ...deliveryArgs, now: v.number() };

export const resolveDelivery = internalQuery({
  args: resolveArgs,
  handler: async (
    ctx,
    { notificationId, generation, confirmedDateKey, dateRescheduled, now }
  ): Promise<DeliveryTarget | null> => {
    const notification = await ctx.db.get(notificationId);
    if (!notification?.eventId || !isDiscordDmType(notification.type))
      return null;
    const preferredType = dateRescheduled ? 'DATE_CHANGED' : notification.type;
    const expiresAt = Math.min(
      notification._creationTime + deliveryLifetimeMs,
      notification.type === 'EVENT_REMINDER'
        ? (notification.datetime ?? Infinity)
        : Infinity
    );
    if (expiresAt <= now) return null;
    const { method } = await getMethod(ctx, notification.personId);
    if (
      !method?.enabled ||
      method.discordDm?.status !== 'active' ||
      method.discordDm.generation !== generation ||
      !method.discordDm.channelId ||
      !(await isTypeEnabled(
        ctx,
        method._id,
        preferredType,
        notification._creationTime
      ))
    )
      return null;
    const eventId = notification.eventId;
    const [person, event, membership, ban, mute] = await Promise.all([
      ctx.db.get(notification.personId),
      ctx.db.get(eventId),
      getEventMembershipForPerson(ctx, eventId, notification.personId),
      ctx.db
        .query('eventBans')
        .withIndex('by_person_event', q =>
          q.eq('personId', notification.personId).eq('eventId', eventId)
        )
        .unique(),
      ctx.db
        .query('mutedEvents')
        .withIndex('by_person_event', q =>
          q.eq('personId', notification.personId).eq('eventId', eventId)
        )
        .unique(),
    ]);
    if (!event || !person || !membership || ban || mute) return null;
    const hasConfirmedDate =
      notification.type === 'EVENT_REMINDER' ||
      notification.type === 'DATE_CHOSEN';
    if (hasConfirmedDate && notification.datetime !== event.chosenDateTime)
      return null;
    if (
      confirmedDateKey &&
      (event.chosenDateTime === undefined ||
        confirmedDateKey !==
          rsvpDateKey(event.chosenDateTime, event.chosenEndDateTime))
    )
      return null;
    if (
      notification.type === 'EVENT_REMINDER' &&
      membership.rsvpStatus === 'NO'
    )
      return null;
    if (
      notification.type === 'DATE_RESET' &&
      event.chosenDateTime !== undefined
    )
      return null;
    const accounts = await getDiscordAccounts(ctx, person.userId);
    if (
      !accounts.some(
        account =>
          account.id === method.discordDm?.linkedAccountId &&
          account.discordUserId === method.value
      )
    )
      return null;

    let actionRow: DeliveryActionRow | undefined;
    if (
      hasConfirmedDate &&
      event.chosenDateTime !== undefined &&
      classifyEventLifecycle(event, now) === 'UPCOMING'
    ) {
      actionRow = discordRsvpActionRow(
        eventId,
        rsvpDateKey(event.chosenDateTime, event.chosenEndDateTime)
      );
    } else if (
      (notification.type === 'DATE_CHANGED' ||
        notification.type === 'DATE_RESET') &&
      event.chosenDateTime == null &&
      event.completedAt == null
    ) {
      const options = ctx.db
        .query('potentialDateTimes')
        .withIndex('by_event', q => q.eq('eventId', eventId));
      for await (const option of options) {
        if (!isDateOptionPassed(option, now)) {
          actionRow = discordAvailabilityActionRow(eventId);
          break;
        }
      }
    }

    const title = event.title
      .slice(0, 240)
      .replace(/[\r\n]+/g, ' ')
      .replace(/[\\*_~`>|[\]()]/g, '\\$&');
    const url = new URL(
      `/event/${eventId}`,
      process.env.SITE_URL || 'https://groupi.gg'
    );
    const date =
      hasConfirmedDate && notification.datetime !== undefined
        ? ` <t:${Math.floor(notification.datetime / 1000)}:F>${event.chosenEndDateTime === undefined ? '' : ` to <t:${Math.floor(event.chosenEndDateTime / 1000)}:F>`}`
        : '';
    const summary = dateRescheduled
      ? 'has rescheduled to'
      : dmSummaries[notification.type];
    return {
      channelId: method.discordDm.channelId,
      methodId: method._id,
      content: `**${title}** ${summary}${date}.\n<${url.href}>`,
      expiresAt,
      actionRow,
    };
  },
});

const resolve = makeFunctionReference<
  'query',
  ObjectType<typeof resolveArgs>,
  DeliveryTarget | null
>('notifications/discordDm:resolveDelivery');

export const deliverNotification = internalAction({
  args: { ...deliveryArgs, attempt: v.number() },
  handler: async (
    ctx,
    { notificationId, generation, confirmedDateKey, dateRescheduled, attempt }
  ) => {
    // Reuse the exact channel proven by setup. A stable nonce deduplicates
    // retries when Discord accepts a send but the response is lost.
    const nonceBytes = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(notificationId)
    );
    const nonce = Array.from(new Uint8Array(nonceBytes).slice(0, 12), byte =>
      byte.toString(16).padStart(2, '0')
    ).join('');
    const target = await ctx.runQuery(resolve, {
      notificationId,
      generation,
      confirmedDateKey,
      dateRescheduled,
      now: Date.now(),
    });
    if (!target) return null;
    let result: ProviderResult;
    try {
      result = await sendMessage(
        ctx,
        target.channelId,
        target.content,
        nonce,
        target.actionRow
      );
    } catch {
      result = { retryAfterMs: 5000 };
    }
    if (result === 'refused') {
      await ctx.runMutation(finish, {
        methodId: target.methodId,
        generation,
        status: 'paused',
      });
    } else if (typeof result === 'object' && attempt < 3) {
      const delay = Math.max(result.retryAfterMs, 5000 * 2 ** attempt);
      if (Date.now() + delay < target.expiresAt)
        await ctx.scheduler.runAfter(delay, deliver, {
          notificationId,
          generation,
          confirmedDateKey,
          dateRescheduled,
          attempt: attempt + 1,
        });
    }
    return null;
  },
});
