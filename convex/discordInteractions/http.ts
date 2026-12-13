import { z } from 'zod';
import { internal } from '../_generated/api';
import { httpAction } from '../_generated/server';
import { handleAvailability } from './availabilityHttp';
import { canPostInvitePublicly, parseInviteExpiry } from './inviteOptions';
import { rsvpAutocomplete, rsvpResponse } from './rsvpHttp';
import { createListLink } from './linkState';
import { verifyDiscordInteractionSignature } from './signature';

const snowflake = z.string().regex(/^\d{1,20}$/);
const user = z.object({ id: snowflake });
const refreshListId = 'groupi:event:list';
const permissions = z.string().regex(/^\d{1,20}$/);
const commandOption = z.object({
  type: z.number(),
  name: z.string(),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
  focused: z.boolean().optional(),
});
const interaction = z.object({
  type: z.number(),
  id: z.string().optional(),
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

export function privateReply(content: string, components: unknown[] = []) {
  return Response.json({
    type: 4,
    data: { flags: 64, content, allowed_mentions: { parse: [] }, components },
  });
}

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
  const { type, id, data, user, member } = parsed.data;
  if (type === 1) return Response.json({ type: 1 });
  const discordUserId = member?.user.id ?? user?.id;
  const firstOption = data?.name === 'event' ? data.options?.[0] : undefined;
  const subcommand = firstOption?.type === 1 ? firstOption : undefined;
  if (discordUserId) {
    const availability = await handleAvailability(ctx, {
      discordUserId,
      interactionId: id,
      issuedAt: Number(request.headers.get('X-Signature-Timestamp')) * 1000,
      command: type === 2 ? subcommand?.name : undefined,
      customId: type === 3 ? data?.custom_id : undefined,
      values: data?.values,
    });
    if (availability) return availability;
  }
  if (type === 4) {
    if (subcommand?.name === 'rsvp')
      return rsvpAutocomplete(ctx, discordUserId, subcommand.options);
    const eventOption = subcommand?.options?.find(
      option => option.type === 3 && option.name === 'event' && option.focused
    );
    const choices =
      discordUserId &&
      subcommand?.name === 'invite' &&
      typeof eventOption?.value === 'string'
        ? await ctx.runQuery(
            internal.discordInteractions.queries.inviteChoices,
            {
              discordUserId,
              search: eventOption.value.slice(0, 100),
            }
          )
        : [];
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
      return privateReply(
        'Connect your Discord account in Groupi settings to invite people.'
      );
    if (result.status === 'unavailable')
      return privateReply(
        'Choose an event you have permission to invite people to.'
      );
    const link = new URL(`/invite/${result.token}`, origin.data);
    if (!canPostInvitePublicly(parsed.data))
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
    return rsvpResponse(ctx, privateReply, {
      discordUserId,
      interactionId: snowflake.safeParse(id).data,
      options: subcommand?.options,
      customId: rsvpButton ? data?.custom_id : undefined,
    });
  const listCommand = type === 2 && subcommand?.name === 'list';
  const refreshList = type === 3 && data?.custom_id === refreshListId;
  if (!discordUserId || (!listCommand && !refreshList))
    return privateReply('This Groupi command is unavailable.');

  const events = await ctx.runQuery(internal.discordInteractions.queries.list, {
    discordUserId,
  });
  if (events === null) {
    const link = await createListLink(
      discordUserId,
      Number(request.headers.get('X-Signature-Timestamp')) * 1000
    );
    if (!link)
      return privateReply(
        'Connecting Discord is temporarily unavailable. Try again later.'
      );
    return privateReply(
      'Connect your Discord account to Groupi to see your events.',
      [
        {
          type: 1,
          components: [
            { type: 2, style: 5, label: 'Connect to Groupi', url: link },
            {
              type: 2,
              style: 1,
              label: 'Show my events',
              custom_id: refreshListId,
            },
          ],
        },
      ]
    );
  }
  if (!events.length)
    return privateReply(
      'You have no upcoming events or events collecting availability.'
    );

  const origin = process.env.SITE_URL;
  const header = '**Your Groupi events**';
  const lines = events.map(event => {
    const title = escapeMarkdown(event.title);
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
  return privateReply(content);
});
