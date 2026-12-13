import { z } from 'zod';
import { internal } from '../_generated/api';
import { httpAction } from '../_generated/server';
import { handleAvailability } from './availabilityHttp';
import { createListLink } from './linkState';
import { verifyDiscordInteractionSignature } from './signature';

const snowflake = z.string().regex(/^\d{1,20}$/);
const user = z.object({ id: snowflake });
const refreshListId = 'groupi:event:list';
const interaction = z.object({
  type: z.number(),
  id: z.string().optional(),
  user: user.optional(),
  member: z.object({ user }).optional(),
  data: z
    .object({
      name: z.string().optional(),
      custom_id: z.string().optional(),
      values: z.array(z.string()).optional(),
      options: z
        .array(z.object({ type: z.number(), name: z.string() }))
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
  const { type, data, user, member } = parsed.data;
  if (type === 1) return Response.json({ type: 1 });
  const discordUserId = member?.user.id ?? user?.id;
  if (discordUserId) {
    const availability = await handleAvailability(ctx, {
      discordUserId,
      interactionId: parsed.data.id,
      issuedAt: Number(request.headers.get('X-Signature-Timestamp')) * 1000,
      command:
        type === 2 && data?.name === 'event' && data.options?.[0]?.type === 1
          ? data.options[0].name
          : undefined,
      customId: type === 3 ? data?.custom_id : undefined,
      values: data?.values,
    });
    if (availability) return availability;
  }
  const listCommand =
    type === 2 &&
    data?.name === 'event' &&
    data.options?.[0]?.type === 1 &&
    data.options[0].name === 'list';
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
