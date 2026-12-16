import { z } from 'zod';
import { internal } from '../_generated/api';
import {
  httpAction,
  internalAction,
  type ActionCtx,
} from '../_generated/server';
import { v } from 'convex/values';
import { respondToActivityLaunch } from '../discordActivity/http';
import { discordAvailabilityPrefix } from './availabilityControls';
import { discordJob } from './receipts';
import { editInviteDeliveryStatus, sendInteractionResponse } from './webhook';
import { handleAvailability } from './availabilityHttp';
import { canPostInvitePublicly, parseInviteExpiry } from './inviteOptions';
import { rsvpResponse } from './rsvpHttp';
import { connectChoice, connectReply, privateReply } from './connectReply';
import { verifyDiscordInteractionSignature } from './signature';

const snowflake = z.string().regex(/^\d{1,20}$/);
const user = z.object({ id: snowflake });
const refreshListId = 'groupi:event:list';
const listControl = /^groupi:event:list:(next|previous):([\w;]+)$/;

function listCursor(customId: string | undefined) {
  const page = listControl.exec(customId ?? '');
  if (!page) return undefined;
  const [, direction, eventId] = page;
  if (direction !== 'next' && direction !== 'previous') return undefined;
  return { direction, eventId } as const;
}
const permissions = z.string().regex(/^\d{1,20}$/);
const commandOption = z.object({
  type: z.number(),
  name: z.string(),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
  focused: z.boolean().optional(),
});
const interaction = z.object({
  type: z.number(),
  application_id: snowflake,
  id: z.string().optional(),
  token: z.string().min(1).max(512).optional(),
  context: z.number().optional(),
  user: user.optional(),
  member: z.object({ user, permissions: permissions.optional() }).optional(),
  channel: z.object({ type: z.number().optional() }).optional(),
  app_permissions: permissions.optional(),
  authorizing_integration_owners: z
    .object({ '0': snowflake.optional() })
    .optional(),
  data: z
    .object({
      type: z.number().optional(),
      name: z.string().optional(),
      custom_id: z.string().optional(),
      values: z.array(z.string()).optional(),
      options: z
        .array(
          commandOption.extend({ options: z.array(commandOption).optional() })
        )
        .optional(),
    })
    .optional(),
});

function escapeMarkdown(text: string) {
  return text.replace(/\s+/g, ' ').replace(/[\\`*_~|<>[\]()]/g, '\\$&');
}

export const interactions = httpAction(async (ctx, request) => {
  const body = await request.arrayBuffer();
  if (
    !(await verifyDiscordInteractionSignature(
      request,
      body,
      process.env.DISCORD_PUBLIC_KEY
    ))
  )
    return new Response('Invalid Discord signature', { status: 401 });
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return new Response('Invalid interaction', { status: 400 });
  }
  const parsed = interaction.safeParse(payload);
  if (!parsed.success)
    return new Response('Invalid interaction', { status: 400 });
  const { type, application_id: appId, data } = parsed.data;
  if (appId !== process.env.DISCORD_CLIENT_ID)
    return new Response('Invalid Discord application', { status: 401 });
  if (type === 1) return Response.json({ type: 1 });
  if (type === 2 && data?.type === 4) {
    if (appId !== process.env.DISCORD_ACTIVITY_CLIENT_ID)
      return new Response('Invalid Discord Activity', { status: 400 });
    return respondToActivityLaunch(ctx, payload, appId);
  }
  const issuedAt = Number(request.headers.get('X-Signature-Timestamp')) * 1000;
  const { id, token } = parsed.data;
  const command = eventSubcommand(data)?.name;
  const component = type === 3 ? data?.custom_id : undefined;
  const availability = component?.startsWith(`${discordAvailabilityPrefix}:`);
  const supported =
    (type === 2 &&
      ['invite', 'rsvp', 'availability', 'list'].includes(command ?? '')) ||
    component?.startsWith('groupi:event:rsvp:') ||
    availability ||
    component === refreshListId ||
    listControl.test(component ?? '');
  if (supported && token && id && snowflake.safeParse(id).success) {
    const updateMessage = Boolean(
      availability &&
        (component === `${discordAvailabilityPrefix}:pick` ||
          component?.startsWith(`${discordAvailabilityPrefix}:draft:`) ||
          component?.startsWith(`${discordAvailabilityPrefix}:events:`))
    );
    try {
      await ctx.runMutation(internal.discordInteractions.receipts.enqueue, {
        interactionId: id,
        payload: JSON.stringify(parsed.data),
        issuedAt,
        updateMessage,
      });
    } catch {
      return privateReply(
        'Groupi is temporarily unavailable. Try the command again.'
      );
    }
    return Response.json(
      updateMessage ? { type: 6 } : { type: 5, data: { flags: 64 } }
    );
  }

  return dispatchInteraction(ctx, parsed.data, issuedAt);
});

type Interaction = z.infer<typeof interaction>;

function eventSubcommand(data: Interaction['data']) {
  const option = data?.name === 'event' ? data.options?.[0] : undefined;
  return option?.type === 1 ? option : undefined;
}

async function dispatchInteraction(
  ctx: ActionCtx,
  payload: Interaction,
  issuedAt: number
) {
  const { type, id, data, user, member } = payload;
  const discordUserId = member?.user.id ?? user?.id;
  const subcommand = eventSubcommand(data);
  if (discordUserId) {
    const availability = await handleAvailability(ctx, {
      discordUserId,
      interactionId: id,
      issuedAt,
      command: type === 2 ? subcommand?.name : undefined,
      customId: type === 3 ? data?.custom_id : undefined,
      values: data?.values,
    });
    if (availability) return availability;
  }
  if (type === 4) {
    const eventOption = subcommand?.options?.find(
      option => option.type === 3 && option.name === 'event' && option.focused
    );
    if (
      !discordUserId ||
      typeof eventOption?.value !== 'string' ||
      (subcommand?.name !== 'invite' && subcommand?.name !== 'rsvp')
    )
      return Response.json({ type: 8, data: { choices: [] } });
    const choices: { name: string; value: string }[] = [];
    const deadline = Date.now() + 1500;
    let cursor: { direction: 'next'; eventId: string } | undefined;
    do {
      const page = await ctx.runQuery(
        internal.discordInteractions.queries.choices,
        {
          discordUserId,
          search: eventOption.value.slice(0, 100),
          mode: subcommand.name,
          cursor,
        }
      );
      if (page === null)
        return Response.json({ type: 8, data: { choices: [connectChoice] } });
      choices.push(
        ...page.events.slice(0, 25 - choices.length).map(event => ({
          name:
            Array.from(event.title.replace(/\s+/g, ' ').trim())
              .slice(0, 100)
              .join('') || 'Untitled event',
          value: event.id,
        }))
      );
      cursor = page.next
        ? { direction: 'next', eventId: page.next }
        : undefined;
    } while (cursor && choices.length < 25 && Date.now() < deadline);
    return Response.json({ type: 8, data: { choices } });
  }
  if (type === 2 && discordUserId && subcommand?.name === 'invite') {
    const selectedEvent = subcommand.options?.find(
      option => option.type === 3 && option.name === 'event'
    )?.value;
    const interactionId = snowflake.safeParse(id);
    if (typeof selectedEvent !== 'string' || !interactionId.success)
      return privateReply('Choose an event from the invite suggestions.');

    const expiresOption = subcommand.options?.find(
      option => option.name === 'expires'
    );
    const usesOption = subcommand.options?.find(
      option => option.name === 'max_uses'
    );
    const expiresAt = expiresOption
      ? parseInviteExpiry(expiresOption.value)
      : undefined;
    if (expiresAt === null)
      return privateReply(
        'Enter a future expiry with its timezone, such as 2027-01-01T18:00:00Z.'
      );
    const maxUses = z
      .number()
      .int()
      .min(1)
      .max(10000)
      .safeParse(usesOption?.value);
    if (usesOption && !maxUses.success)
      return privateReply('Enter a maximum use count between 1 and 10,000.');

    const origin = z
      .url({ protocol: /^https?$/ })
      .safeParse(process.env.SITE_URL);
    if (!origin.success)
      return privateReply(
        'Invite links are temporarily unavailable. Try again later.'
      );
    const result = await ctx.runMutation(
      internal.discordInteractions.invites.create,
      {
        discordUserId,
        interactionId: interactionId.data,
        selectedEvent,
        expiresAt,
        usesTotal: maxUses.data,
      }
    );
    if (result.status === 'unlinked')
      return connectReply(discordUserId, issuedAt, 'invite');
    if (result.status === 'unavailable')
      return privateReply(
        'Choose an event you have permission to invite people to.'
      );
    const link = new URL(`/invite/${result.token}`, origin.data);
    if (!canPostInvitePublicly(payload))
      return privateReply(
        `The invite was not posted in this conversation. Copy this link to share it:\n<${link}>`
      );
    return Response.json({
      type: 4,
      data: {
        content: `${escapeMarkdown(result.title.slice(0, 500))}\n<${link}>`,
        allowed_mentions: { parse: [] },
      },
    });
  }
  const rsvpButton =
    type === 3 && data?.custom_id?.startsWith('groupi:event:rsvp:');
  if (
    discordUserId &&
    ((type === 2 && subcommand?.name === 'rsvp') || rsvpButton)
  )
    return rsvpResponse(ctx, {
      issuedAt,
      discordUserId,
      interactionId: snowflake.safeParse(id).data,
      options: subcommand?.options,
      customId: rsvpButton ? data?.custom_id : undefined,
    });
  const listCommand = type === 2 && subcommand?.name === 'list';
  const cursor = type === 3 ? listCursor(data?.custom_id) : undefined;
  const refreshList = type === 3 && data?.custom_id === refreshListId;
  if (!discordUserId || (!listCommand && !refreshList && !cursor))
    return privateReply('This Groupi command is unavailable.');

  const page = await ctx.runQuery(internal.discordInteractions.queries.list, {
    discordUserId,
    cursor,
  });
  if (page === null) return connectReply(discordUserId, issuedAt, 'list');
  const { events, next, previous } = page;
  const navigation = [
    ...(previous
      ? [
          {
            type: 2,
            style: 2,
            label: 'Previous events',
            custom_id: `${refreshListId}:previous:${previous}`,
          },
        ]
      : []),
    ...(next
      ? [
          {
            type: 2,
            style: 2,
            label: 'Next events',
            custom_id: `${refreshListId}:next:${next}`,
          },
        ]
      : []),
  ];
  const components = navigation.length
    ? [{ type: 1, components: navigation }]
    : [];
  if (!events.length)
    return privateReply(
      navigation.length
        ? 'No upcoming events on this page.'
        : 'You have no upcoming events or events collecting availability.',
      components
    );

  const origin = process.env.SITE_URL;
  const header = '**Your Groupi events**';
  const lines = events.map(event => {
    const title = escapeMarkdown(event.title.slice(0, 120));
    const name = origin
      ? `[${title}](${new URL(`/event/${event.id}`, origin)})`
      : title;
    const status =
      event.startsAt === null
        ? 'Collecting availability'
        : `<t:${Math.floor(event.startsAt / 1000)}:f>`;
    return `• ${name} · ${status}`;
  });
  let content = header;
  for (const [index, line] of lines.entries()) {
    const remaining = lines.length - index;
    if (content.length + line.length + 1 + (remaining > 1 ? 80 : 0) > 2000) {
      content += `\nOpen Groupi to see ${remaining} more ${remaining === 1 ? 'event' : 'events'}.`;
      break;
    }
    content += `\n${line}`;
  }
  return privateReply(content, components);
}

const deferredLifetimeMs = 15 * 60 * 1000;

export const deliverResponse = internalAction({
  args: {
    ...discordJob,
    attempt: v.number(),
    inviteDeliveryStatus: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (
    ctx: ActionCtx,
    { attempt, inviteDeliveryStatus, ...job }
  ): Promise<null> => {
    const expiresAt = job.issuedAt + deferredLifetimeMs;
    if (Date.now() >= expiresAt) return null;
    const interactionData = interaction.parse(JSON.parse(job.payload));
    const { application_id: appId, token } = interactionData;
    if (!token || appId !== process.env.DISCORD_CLIENT_ID) return null;
    const deliver = async () => {
      let response;
      try {
        response = await dispatchInteraction(
          ctx,
          interactionData,
          job.issuedAt
        );
      } catch {
        response = privateReply(
          'Groupi could not finish this command. Try it again.'
        );
      }
      return sendInteractionResponse(ctx, {
        appId,
        token,
        updateMessage: job.updateMessage,
        reply: await response.json(),
      });
    };

    const delivery = inviteDeliveryStatus
      ? await editInviteDeliveryStatus(ctx, appId, token, inviteDeliveryStatus)
      : await deliver();
    if (delivery !== null && attempt < 4) {
      const retry =
        typeof delivery === 'number'
          ? { delay: delivery, inviteDeliveryStatus }
          : delivery;
      const delay = Math.max(retry.delay, 1000 * 2 ** attempt);
      if (Date.now() + delay < expiresAt)
        await ctx.scheduler.runAfter(
          delay,
          internal.discordInteractions.http.deliverResponse,
          {
            ...job,
            attempt: attempt + 1,
            inviteDeliveryStatus: retry.inviteDeliveryStatus,
          }
        );
    }
    return null;
  },
});
