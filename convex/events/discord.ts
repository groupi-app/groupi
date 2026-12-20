import {
  classifyEventLifecycle,
  isDateOptionPassed,
} from '@groupi/shared/utils';
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { getEventMembershipForPerson } from '../auth';
import { canInviteMembers } from '../invites/permissions';

export const discordEventSummary = v.object({
  id: v.id('events'),
  title: v.string(),
  startsAt: v.union(v.number(), v.null()),
});

export const discordEventCursor = v.object({
  eventId: v.string(),
  direction: v.union(v.literal('next'), v.literal('previous')),
});

export const discordEventPage = v.object({
  events: v.array(discordEventSummary),
  next: v.optional(v.string()),
  previous: v.optional(v.string()),
});

type Options = {
  mode?: 'upcoming' | 'voting' | 'rsvp' | 'invite';
  search?: string;
  cursor?: { eventId: string; direction: 'next' | 'previous' };
  limit: number;
};

const membershipScanLimit = 64;

async function hasFutureOptions(
  ctx: QueryCtx | MutationCtx,
  event: Doc<'events'>,
  now: number
) {
  for await (const option of ctx.db
    .query('potentialDateTimes')
    .withIndex('by_event', q => q.eq('eventId', event._id))) {
    if (!isDateOptionPassed(option, now)) return true;
  }
  return false;
}

export async function listDiscordEvents(
  ctx: QueryCtx | MutationCtx,
  personId: Id<'persons'>,
  { mode = 'upcoming', cursor, search, limit }: Options
) {
  const now = Date.now();
  const filter = search?.trim().toLowerCase();
  const after = cursor && ctx.db.normalizeId('events', cursor.eventId);
  const backwards = cursor?.direction === 'previous' && Boolean(after);
  const memberships = await ctx.db
    .query('memberships')
    .withIndex('by_person_event', q => {
      const byPerson = q.eq('personId', personId);
      if (!after) return byPerson;
      return backwards
        ? byPerson.lt('eventId', after)
        : byPerson.gt('eventId', after);
    })
    .order(backwards ? 'desc' : 'asc')
    .take(membershipScanLimit + 1);

  const events = [];
  let inspected = 0;
  for (const { eventId } of memberships.slice(0, membershipScanLimit)) {
    inspected++;
    const event = await ctx.db.get(eventId);
    if (!event || (filter && !event.title.toLowerCase().includes(filter)))
      continue;
    const membership = await getEventMembershipForPerson(
      ctx,
      eventId,
      personId
    );
    if (!membership) continue;
    if (mode === 'invite') {
      if (
        event.category === 'GROUP' ||
        !canInviteMembers(event, membership.role)
      )
        continue;
    } else if (
      (mode === 'rsvp' && event.chosenDateTime == null) ||
      (mode === 'voting' && event.chosenDateTime != null) ||
      classifyEventLifecycle(event, now) === 'COMPLETED' ||
      (event.chosenDateTime == null &&
        !(await hasFutureOptions(ctx, event, now)))
    ) {
      continue;
    }
    events.push({
      id: eventId,
      title: event.title,
      startsAt: event.chosenDateTime ?? null,
    });
    if (events.length === limit) break;
  }

  const first = memberships[0]?.eventId;
  const last = memberships[inspected - 1]?.eventId;
  const hasMore = inspected < memberships.length;
  return {
    events: events.sort(
      (first, second) =>
        (first.startsAt ?? Infinity) - (second.startsAt ?? Infinity) ||
        first.title.localeCompare(second.title)
    ),
    next: backwards
      ? (first ?? after ?? undefined)
      : hasMore
        ? last
        : undefined,
    previous: backwards
      ? hasMore
        ? last
        : undefined
      : after
        ? (first ?? after)
        : undefined,
  };
}
