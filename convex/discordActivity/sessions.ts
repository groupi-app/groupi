import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import { internal } from '../_generated/api';
import {
  internalMutation,
  internalQuery,
  type QueryCtx,
  type MutationCtx,
} from '../_generated/server';
import { latestResponses, readOwnResponse } from '../availability/reads';
import {
  submitAvailabilityArgs,
  submitAvailabilityForPerson,
} from '../availability/writes';
import { resolveDiscordPerson } from '../discordInteractions/identity';
import {
  chooseEventDateForPerson,
  EVENT_SCHEDULING_ROLE,
} from '../events/scheduling';
import {
  isDateOptionPassed,
  isScheduledEventComplete,
} from '@groupi/shared/utils';
import { canViewAttendance } from '../events/attendance';
import { getEventMembershipForPerson } from '../auth';

const sessionActor = { instanceId: v.string(), discordUserId: v.string() };
const denied = {
  status: 'denied' as const,
  message:
    'You do not have access to the event selected for this planning session.',
};
const unlinked = {
  status: 'denied' as const,
  message:
    'Link this Discord account in Groupi settings, then reopen the Activity.',
};

function findSession(ctx: QueryCtx | MutationCtx, instanceId: string) {
  return ctx.db
    .query('discordActivitySessions')
    .withIndex('by_instance', q => q.eq('instanceId', instanceId))
    .unique();
}

export const checkLink = internalQuery({
  args: { discordUserId: v.string() },
  handler: async (ctx, { discordUserId }) =>
    Boolean(await resolveDiscordPerson(ctx, discordUserId)),
});

export const recordLaunch = internalMutation({
  args: sessionActor,
  handler: async (ctx, { instanceId, discordUserId }) => {
    // Discord may route another invocation to a running instance.
    if (await findSession(ctx, instanceId)) return;
    const sessionId = await ctx.db.insert('discordActivitySessions', {
      instanceId,
      starterDiscordUserId: discordUserId,
    });
    await ctx.scheduler.runAfter(
      7 * 24 * 60 * 60 * 1000,
      internal.discordActivity.sessions.expire,
      { sessionId }
    );
  },
});

export const expire = internalMutation({
  args: { sessionId: v.id('discordActivitySessions') },
  handler: async (ctx, { sessionId }) => {
    await ctx.db.delete(sessionId);
  },
});

async function eventMember(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<'events'>,
  personId: Id<'persons'>
) {
  const [event, membership] = await Promise.all([
    ctx.db.get(eventId),
    getEventMembershipForPerson(ctx, eventId, personId),
  ]);
  if (!event || !membership) return null;
  return { event, membership };
}

function dates(ctx: QueryCtx | MutationCtx, eventId: Id<'events'>) {
  return ctx.db
    .query('potentialDateTimes')
    .withIndex('by_event', q => q.eq('eventId', eventId));
}

async function canSelectEvent(
  ctx: QueryCtx | MutationCtx,
  event: NonNullable<Awaited<ReturnType<typeof eventMember>>>['event']
) {
  const now = Date.now();
  if (
    event.chosenDateTime !== undefined ||
    isScheduledEventComplete(event, now)
  )
    return false;
  for await (const option of dates(ctx, event._id)) {
    if (!isDateOptionPassed(option, now)) return true;
  }
  return false;
}

export const read = internalQuery({
  args: sessionActor,
  handler: async (ctx, { instanceId, discordUserId }) => {
    const [session, person] = await Promise.all([
      findSession(ctx, instanceId),
      resolveDiscordPerson(ctx, discordUserId),
    ]);
    if (!person) return unlinked;
    if (!session) return { status: 'launching' as const };
    if (!session.eventId) {
      if (session.starterDiscordUserId !== discordUserId)
        return { status: 'waiting' as const };
      const events = [];
      for await (const membership of ctx.db
        .query('memberships')
        .withIndex('by_person', q => q.eq('personId', person._id))) {
        const viewer = await eventMember(ctx, membership.eventId, person._id);
        if (viewer && (await canSelectEvent(ctx, viewer.event)))
          events.push({ id: viewer.event._id, title: viewer.event.title });
      }
      return { status: 'select' as const, events };
    }

    const viewer = await eventMember(ctx, session.eventId, person._id);
    if (!viewer) return denied;
    const { event, membership } = viewer;
    const eventDetails = {
      id: event._id,
      title: event.title,
      timezone: event.timezone,
    };
    if (event.chosenDateTime !== undefined) {
      return {
        status: 'confirmed' as const,
        event: {
          ...eventDetails,
          chosenDateTime: event.chosenDateTime,
          chosenEndDateTime: event.chosenEndDateTime ?? null,
        },
      };
    }
    const now = Date.now();
    const canSeeSummary = canViewAttendance(event, membership);
    const [options, candidates] = await Promise.all([
      dates(ctx, event._id).collect(),
      canSeeSummary
        ? ctx.db
            .query('memberships')
            .withIndex('by_event', q => q.eq('eventId', event._id))
            .collect()
        : [],
    ]);
    const members = [];
    for (const candidate of candidates) {
      const current = await getEventMembershipForPerson(
        ctx,
        event._id,
        candidate.personId
      );
      if (current) members.push(current);
    }
    const memberIds = new Set(members.map(member => member._id));
    return {
      status: 'ready' as const,
      event: eventDetails,
      canConfirm: membership.role === EVENT_SCHEDULING_ROLE,
      options: await Promise.all(
        options.map(async option => {
          const details = {
            id: option._id,
            dateTime: option.dateTime,
            endDateTime: option.endDateTime ?? null,
            canVote: !isDateOptionPassed(option, now),
            isFuture: option.dateTime > now,
          };
          if (!canSeeSummary) {
            const own = await readOwnResponse(ctx, membership._id, option._id);
            return {
              ...details,
              summary: null,
              ownStatus: own?.status ?? 'PENDING',
            };
          }
          const responses = latestResponses(
            await ctx.db
              .query('availabilities')
              .withIndex('by_potential_date', q =>
                q.eq('potentialDateTimeId', option._id)
              )
              .collect()
          );
          const summary = { yes: 0, maybe: 0, no: 0, pending: members.length };
          for (const response of responses) {
            if (
              !memberIds.has(response.membershipId) ||
              response.status === 'PENDING'
            )
              continue;
            if (response.status === 'YES') summary.yes++;
            if (response.status === 'MAYBE') summary.maybe++;
            if (response.status === 'NO') summary.no++;
            summary.pending--;
          }
          return {
            ...details,
            summary,
            ownStatus:
              responses.find(
                response => response.membershipId === membership._id
              )?.status ?? ('PENDING' as const),
          };
        })
      ),
    };
  },
});

export const select = internalMutation({
  args: { ...sessionActor, eventId: v.string() },
  handler: async (ctx, { instanceId, discordUserId, eventId: rawEventId }) => {
    const [session, person] = await Promise.all([
      findSession(ctx, instanceId),
      resolveDiscordPerson(ctx, discordUserId),
    ]);
    const eventId = ctx.db.normalizeId('events', rawEventId);
    if (
      !session ||
      session.starterDiscordUserId !== discordUserId ||
      !person ||
      !eventId
    )
      return false;
    const viewer = await eventMember(ctx, eventId, person._id);
    if (!viewer) return false;
    if (session.eventId) return session.eventId === eventId;
    if (!(await canSelectEvent(ctx, viewer.event))) return false;
    await ctx.db.patch(session._id, { eventId });
    return true;
  },
});

async function selectedEventMember(
  ctx: MutationCtx,
  instanceId: string,
  discordUserId: string
) {
  const [session, person] = await Promise.all([
    findSession(ctx, instanceId),
    resolveDiscordPerson(ctx, discordUserId),
  ]);
  if (!session?.eventId || !person) return null;
  return eventMember(ctx, session.eventId, person._id);
}

export const vote = internalMutation({
  args: {
    ...sessionActor,
    optionId: v.string(),
    status: submitAvailabilityArgs.fields.responses.element.fields.status,
  },
  handler: async (ctx, { instanceId, discordUserId, optionId, status }) => {
    const viewer = await selectedEventMember(ctx, instanceId, discordUserId);
    if (!viewer || viewer.event.chosenDateTime !== undefined) return false;
    const potentialDateTimeId = ctx.db.normalizeId(
      'potentialDateTimes',
      optionId
    );
    if (!potentialDateTimeId) return false;
    const existing = await readOwnResponse(
      ctx,
      viewer.membership._id,
      potentialDateTimeId
    );
    await submitAvailabilityForPerson(ctx, viewer.membership.personId, {
      eventId: viewer.event._id,
      responses: [{ potentialDateTimeId, status, note: existing?.note }],
    });
    return true;
  },
});

export const confirm = internalMutation({
  args: {
    ...sessionActor,
    optionId: v.string(),
    dateTime: v.number(),
    endDateTime: v.union(v.number(), v.null()),
  },
  handler: async (
    ctx,
    { instanceId, discordUserId, optionId, dateTime, endDateTime }
  ) => {
    const viewer = await selectedEventMember(ctx, instanceId, discordUserId);
    if (!viewer || viewer.membership.role !== EVENT_SCHEDULING_ROLE)
      return 'denied' as const;
    if (viewer.event.chosenDateTime !== undefined) return 'changed' as const;
    const potentialDateTimeId = ctx.db.normalizeId(
      'potentialDateTimes',
      optionId
    );
    const option =
      potentialDateTimeId && (await ctx.db.get(potentialDateTimeId));
    if (
      !option ||
      option.eventId !== viewer.event._id ||
      option.dateTime !== dateTime ||
      (option.endDateTime ?? null) !== endDateTime
    )
      return 'changed' as const;

    await chooseEventDateForPerson(ctx, viewer.membership.personId, {
      eventId: viewer.event._id,
      selectionSource: 'POLL',
      potentialDateTimeId: option._id,
      chosenDateTime: dateTime,
      chosenEndDateTime: endDateTime ?? undefined,
    });
    return 'confirmed' as const;
  },
});
