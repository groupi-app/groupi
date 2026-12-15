import { z } from 'zod';
import type { FunctionArgs, FunctionReturnType } from 'convex/server';
import { internal } from '../_generated/api';
import type { ActionCtx } from '../_generated/server';
import { connectReply } from './connectReply';

import { discordAvailabilityPrefix as prefix } from './availabilityControls';
import { discordRsvpActionRow, rsvpDateKey } from './rsvpControls';
const pickerId = `${prefix}:pick`;
const answer = z.enum(['YES', 'MAYBE', 'NO']);

function draftOperation(
  action: string | undefined,
  rawIndex: string | undefined,
  values: string[] | undefined
):
  | FunctionArgs<
      typeof internal.discordInteractions.availabilityDrafts.advance
    >['operation']
  | null {
  if (action === 'save' && rawIndex === undefined) return { kind: 'save' };
  if (!rawIndex || !/^\d{1,6}$/.test(rawIndex)) return null;
  const index = Number(rawIndex);
  if (action === 'page') return { kind: 'page', page: index };
  const parsed = answer.safeParse(values?.[0]);
  return action === 'choose' && values?.length === 1 && parsed.success
    ? { kind: 'choose', index, answer: parsed.data }
    : null;
}
const choiceLabels = {
  YES: 'Yes',
  MAYBE: 'Maybe',
  NO: 'No',
  PENDING: 'Unanswered',
};

function reply(content: string, components: unknown[] = [], update = false) {
  return Response.json({
    type: update ? 7 : 4,
    data: {
      ...(update ? {} : { flags: 64 }),
      content,
      allowed_mentions: { parse: [] },
      components,
    },
  });
}

function row(...components: unknown[]) {
  return { type: 1, components };
}

function button(label: string, custom_id: string, style = 2) {
  return { type: 2, style, label, custom_id };
}

function menu(custom_id: string, placeholder: string, options: unknown[]) {
  return { type: 3, custom_id, placeholder, options };
}

function timestamp(instant: number) {
  return `<t:${Math.floor(instant / 1000)}:f>`;
}

function editorReply(
  result: FunctionReturnType<
    typeof internal.discordInteractions.availabilityDrafts.open
  >,
  update: boolean
): Response {
  switch (result.kind) {
    case 'unavailable':
      return reply('You no longer have access to this event in Groupi.');
    case 'closed':
      return reply(
        `Voting has closed. The confirmed date is ${timestamp(result.startsAt)}${result.endsAt === undefined ? '' : ` to ${timestamp(result.endsAt)}`}.`,
        result.rsvpEventId
          ? [
              discordRsvpActionRow(
                result.rsvpEventId,
                rsvpDateKey(result.startsAt, result.endsAt)
              ),
            ]
          : [],
        update
      );
    case 'empty':
      return reply('This event has no future proposed dates.', [], update);
    case 'stale':
      return reply(
        'This availability editor is out of date. Reopen it with /event availability.'
      );
    case 'saved':
      return reply('Your availability was saved in Groupi.', [], update);
    case 'editor': {
      const title = result.title
        .slice(0, 200)
        .replace(/\s+/g, ' ')
        .replace(/[\\`*_~|<>[\]()]/g, '\\$&');
      const id = `${prefix}:draft:${result.draftId}:${result.revision}`;
      const lines = result.proposals.map(proposal => {
        const time =
          proposal.endsAt == null
            ? timestamp(proposal.startsAt)
            : `${timestamp(proposal.startsAt)} to ${timestamp(proposal.endsAt)}`;
        return `${proposal.index + 1}. ${time} · ${choiceLabels[proposal.status]}`;
      });
      const selections = result.proposals.map(proposal =>
        row(
          menu(
            `${id}:choose:${proposal.index}`,
            `Answer for date ${proposal.index + 1}`,
            (['YES', 'MAYBE', 'NO'] as const).map(value => ({
              label: choiceLabels[value],
              value,
              ...(proposal.status === value ? { default: true } : {}),
            }))
          )
        )
      );
      const navigation = [
        ...(result.page > 0
          ? [button('Previous', `${id}:page:${result.page - 1}`)]
          : []),
        ...(result.page + 1 < result.pageCount
          ? [button('Next', `${id}:page:${result.page + 1}`)]
          : []),
        button('Save availability', `${id}:save`, 1),
      ];
      return reply(
        [
          `**Availability for ${title}**`,
          ...lines,
          ...(result.pageCount > 1
            ? [`Page ${result.page + 1} of ${result.pageCount}`]
            : []),
        ].join('\n'),
        [...selections, row(...navigation)],
        update
      );
    }
    default:
      return reply('Availability is temporarily unavailable. Try again later.');
  }
}

async function showPicker(
  ctx: ActionCtx,
  discordUserId: string,
  issuedAt: number,
  cursor?: { direction: 'next' | 'previous'; eventId: string }
) {
  const page = await ctx.runQuery(internal.discordInteractions.queries.list, {
    discordUserId,
    cursor,
    voting: true,
  });
  if (!page) return connectReply(discordUserId, issuedAt, 'availability');
  const { events, previous, next } = page;
  const options = events.map(event => ({
    label: event.title.trim().slice(0, 100) || 'Untitled event',
    value: event.id,
  }));
  const navigation = [
    ...(previous
      ? [button('Previous events', `${prefix}:events:previous:${previous}`)]
      : []),
    ...(next ? [button('Next events', `${prefix}:events:next:${next}`)] : []),
  ];
  if (!events.length)
    return reply(
      navigation.length
        ? 'No events collecting availability on this page.'
        : 'You have no events collecting availability.',
      navigation.length ? [row(...navigation)] : [],
      Boolean(cursor)
    );
  return reply(
    'Choose an event to review your availability.',
    [
      row(menu(pickerId, 'Choose an event', options)),
      ...(navigation.length ? [row(...navigation)] : []),
    ],
    Boolean(cursor)
  );
}

export async function handleAvailability(
  ctx: ActionCtx,
  {
    discordUserId,
    interactionId,
    issuedAt,
    command,
    customId,
    values,
  }: {
    discordUserId: string;
    interactionId?: string;
    issuedAt: number;
    command?: string;
    customId?: string;
    values?: string[];
  }
): Promise<Response | null> {
  if (command === 'availability')
    return showPicker(ctx, discordUserId, issuedAt);
  if (!customId?.startsWith(prefix + ':')) return null;
  if (!interactionId || !/^\d{1,20}$/.test(interactionId))
    return reply('Reopen availability with /event availability.');

  const parts = customId.slice(prefix.length + 1).split(':');
  const [operation, value] = parts;
  if (
    operation === 'events' &&
    (value === 'next' || value === 'previous') &&
    parts.length === 3 &&
    parts[2]
  )
    return showPicker(ctx, discordUserId, issuedAt, {
      direction: value,
      eventId: parts[2],
    });

  if (operation === 'draft') {
    const [, draftId, revision, action, rawIndex] = parts;
    const change = draftOperation(action, rawIndex, values);
    if (
      !draftId ||
      !revision ||
      !/^\d{1,6}$/.test(revision) ||
      !change ||
      parts.length > 5
    )
      return editorReply({ kind: 'stale' }, false);
    const result = await ctx.runMutation(
      internal.discordInteractions.availabilityDrafts.advance,
      {
        discordUserId,
        interactionId,
        draftId,
        revision: Number(revision),
        operation: change,
      }
    );
    return editorReply(result, true);
  }

  const eventId = operation === 'pick' ? values?.[0] : operation;
  if (!eventId || parts.length !== 1)
    return reply('Choose an event with /event availability.');
  const result = await ctx.runMutation(
    internal.discordInteractions.availabilityDrafts.open,
    {
      eventId,
      discordUserId,
      interactionId,
    }
  );
  return editorReply(result, operation === 'pick');
}
