import { getOrComputeMemberCount } from '../lib/memberCount';
import { isEventExcludedForPerson } from '../groups/exclusions';
import { groupEventAccessForPerson } from '../groupEvents/access';
import type { QueryCtx } from '../_generated/server';
import { reminderOffsetValidator } from './writes';
import { internalQuery } from '../_generated/server';
import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import {
  getPersonWithUser,
  getEventMembershipForPerson,
  hasEventRoleForPerson,
} from '../auth';

/**
 * Internal queries and mutations for event routes
 */

export const eventSummaryValidator = v.object({
  id: v.id('events'),
  title: v.string(),
  description: v.union(v.string(), v.null()),
  location: v.union(v.string(), v.null()),
  imageUrl: v.union(v.string(), v.null()),
  chosenDateTime: v.union(v.number(), v.null()),
  chosenEndDateTime: v.union(v.number(), v.null()),
  createdAt: v.number(),
  updatedAt: v.number(),
  memberCount: v.number(),
  userRole: v.union(
    v.literal('ORGANIZER'),
    v.literal('MODERATOR'),
    v.literal('ATTENDEE')
  ),
  userRsvpStatus: v.union(
    v.literal('YES'),
    v.literal('MAYBE'),
    v.literal('NO'),
    v.literal('PENDING')
  ),
});

/** Keep source order/cursors while checking Group lifetimes serially across components. */
async function currentEventSummaryInputs(
  ctx: QueryCtx,
  memberships: Doc<'memberships'>[]
) {
  const visible = [];
  for (const membership of memberships) {
    const event = await ctx.db.get(membership.eventId);
    if (!event) continue;
    if (event.category === 'GROUP') {
      const current = await getEventMembershipForPerson(
        ctx,
        event._id,
        membership.personId
      );
      if (current?._id !== membership._id) continue;
    }
    const memberCount =
      event.category === 'GROUP'
        ? await getOrComputeMemberCount(ctx, event._id, event)
        : (event.memberCount ?? 0);
    visible.push({ membership, event, memberCount });
  }
  return visible;
}

export const listUserEvents = internalQuery({
  args: {
    personId: v.id('persons'),
  },
  returns: v.object({ events: v.array(eventSummaryValidator) }),
  handler: async (ctx, { personId }) => {
    // Get all memberships for this person
    const memberships = await ctx.db
      .query('memberships')
      .withIndex('by_person', q => q.eq('personId', personId))
      .collect();

    const summaryInputs = await currentEventSummaryInputs(ctx, memberships);

    // Get event data for each membership
    const events = await Promise.all(
      summaryInputs.map(async ({ membership, event, memberCount }) => {
        // Get image URL
        const imageUrl = event.imageStorageId
          ? await ctx.storage.getUrl(event.imageStorageId)
          : null;

        return {
          id: event._id,
          title: event.title,
          description: event.description ?? null,
          location: event.location ?? null,
          imageUrl,
          chosenDateTime: event.chosenDateTime ?? null,
          chosenEndDateTime: event.chosenEndDateTime ?? null,
          createdAt: event._creationTime,
          updatedAt: event.updatedAt,
          memberCount,
          userRole: membership.role,
          userRsvpStatus: membership.rsvpStatus,
        };
      })
    );

    return {
      events: events.filter(e => e !== null),
    };
  },
});

/** Cursor mode scans at most one bounded membership page, including stale memberships. */
export const listUserEventsPage = internalQuery({
  args: {
    personId: v.id('persons'),
    limit: v.number(),
    cursor: v.union(v.string(), v.null()),
  },
  returns: v.union(
    v.object({
      items: v.array(eventSummaryValidator),
      nextCursor: v.union(v.string(), v.null()),
    }),
    v.object({ error: v.literal('INVALID_CURSOR') })
  ),
  handler: async (ctx, { personId, limit, cursor }) => {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new Error('Invalid page size');
    let nativeCursor: string | null = null;
    if (cursor !== null) {
      try {
        const parsed: unknown = JSON.parse(atob(cursor));
        if (
          typeof parsed !== 'object' ||
          parsed === null ||
          !('personId' in parsed) ||
          parsed.personId !== personId ||
          !('cursor' in parsed) ||
          typeof parsed.cursor !== 'string'
        )
          return { error: 'INVALID_CURSOR' as const };
        nativeCursor = parsed.cursor;
      } catch {
        return { error: 'INVALID_CURSOR' as const };
      }
    }
    const query = ctx.db
      .query('memberships')
      .withIndex('by_person', q => q.eq('personId', personId));
    let page;
    try {
      page = await query.paginate({ cursor: nativeCursor, numItems: limit });
    } catch (error) {
      if (nativeCursor !== null) return { error: 'INVALID_CURSOR' as const };
      throw error;
    }
    const summaryInputs = await currentEventSummaryInputs(ctx, page.page);
    const items = await Promise.all(
      summaryInputs.map(async ({ membership, event, memberCount }) => {
        if (
          event.category !== 'GROUP' &&
          (await isEventExcludedForPerson(ctx, membership.eventId, personId))
        )
          return null;
        return {
          id: event._id,
          title: event.title,
          description: event.description ?? null,
          location: event.location ?? null,
          imageUrl: event.imageStorageId
            ? await ctx.storage.getUrl(event.imageStorageId)
            : null,
          chosenDateTime: event.chosenDateTime ?? null,
          chosenEndDateTime: event.chosenEndDateTime ?? null,
          createdAt: event._creationTime,
          updatedAt: event.updatedAt,
          memberCount,
          userRole: membership.role,
          userRsvpStatus: membership.rsvpStatus,
        };
      })
    );
    return {
      items: items.filter(item => item !== null),
      nextCursor: page.isDone
        ? null
        : btoa(JSON.stringify({ personId, cursor: page.continueCursor })),
    };
  },
});

export const eventDetailValidator = v.object({
  groupGuestPolicy: v.optional(v.object({ enabled: v.boolean() })),
  category: v.optional(v.literal('GROUP')),
  groupId: v.optional(v.id('groups')),
  viewerAuthority: v.optional(
    v.object({
      effectiveRole: v.union(eventSummaryValidator.fields.userRole, v.null()),
      derivedFromGroup: v.boolean(),
      participation: v.union(
        v.object({
          membershipId: v.id('memberships'),
          role: eventSummaryValidator.fields.userRole,
          rsvpStatus: eventSummaryValidator.fields.userRsvpStatus,
        }),
        v.null()
      ),
    })
  ),
  id: v.id('events'),
  title: v.string(),
  description: v.union(v.string(), v.null()),
  location: v.union(v.string(), v.null()),
  imageUrl: v.union(v.string(), v.null()),
  timezone: v.string(),
  chosenDateTime: v.union(v.number(), v.null()),
  chosenEndDateTime: v.union(v.number(), v.null()),
  reminderOffset: v.union(reminderOffsetValidator, v.null()),
  createdAt: v.number(),
  updatedAt: v.number(),
  creator: v.union(
    v.null(),
    v.object({
      id: v.id('persons'),
      user: v.object({
        id: v.string(),
        name: v.union(v.string(), v.null()),
        email: v.union(v.string(), v.null()),
        image: v.union(v.string(), v.null()),
        username: v.union(v.string(), v.null()),
      }),
    })
  ),
  potentialDateTimeOptions: v.array(
    v.object({
      id: v.id('potentialDateTimes'),
      start: v.number(),
      end: v.union(v.number(), v.null()),
      note: v.union(v.string(), v.null()),
    })
  ),
});
/** Event-owned association metadata contains no related Group projection. */
async function groupEventMetadata(
  ctx: QueryCtx,
  event: Doc<'events'>,
  personId?: Id<'persons'>
) {
  if (event.category !== 'GROUP' || !event.groupId) return {};
  const association = { category: 'GROUP' as const, groupId: event.groupId };
  if (!personId) return association;
  const membership = await getEventMembershipForPerson(
    ctx,
    event._id,
    personId
  );
  const access = await groupEventAccessForPerson(ctx, event, personId);
  return {
    ...association,
    ...(access?.isManager || membership?.role === 'ORGANIZER'
      ? { groupGuestPolicy: { enabled: event.allowExternalGuests ?? false } }
      : {}),
    viewerAuthority: {
      effectiveRole: access?.isManager
        ? ('ORGANIZER' as const)
        : (membership?.role ?? null),
      derivedFromGroup: access?.isManager ?? false,
      participation: membership
        ? {
            membershipId: membership._id,
            role: membership.role,
            rsvpStatus: membership.rsvpStatus,
          }
        : null,
    },
  };
}
export async function readEventDetail(
  ctx: QueryCtx,
  eventId: Id<'events'>,
  personId?: Id<'persons'>
) {
  const event = await ctx.db.get(eventId);
  if (!event) return null;

  const metadata = await groupEventMetadata(ctx, event, personId);

  // Get creator data
  const creatorData = await getPersonWithUser(ctx, event.creatorId);

  // Get image URL
  const imageUrl = event.imageStorageId
    ? await ctx.storage.getUrl(event.imageStorageId)
    : null;

  const options = await ctx.db
    .query('potentialDateTimes')
    .withIndex('by_event', q => q.eq('eventId', event._id))
    .collect();
  return {
    ...metadata,
    potentialDateTimeOptions: options.map(opt => ({
      id: opt._id,
      start: opt.dateTime,
      end: opt.endDateTime ?? null,
      note: opt.note ?? null,
    })),
    id: event._id,
    title: event.title,
    description: event.description ?? null,
    location: event.location ?? null,
    imageUrl,
    timezone: event.timezone,
    chosenDateTime: event.chosenDateTime ?? null,
    chosenEndDateTime: event.chosenEndDateTime ?? null,
    reminderOffset: event.reminderOffset ?? null,
    createdAt: event._creationTime,
    updatedAt: event.updatedAt,
    creator: creatorData
      ? {
          id: creatorData.person._id,
          user: {
            id: creatorData.user._id,
            name: creatorData.user.name ?? null,
            email: creatorData.user.email ?? null,
            image: creatorData.user.image ?? null,
            username: creatorData.user.username ?? null,
          },
        }
      : null,
  };
}
export const getEventDetail = internalQuery({
  args: { eventId: v.id('events'), personId: v.id('persons') },
  returns: v.union(eventDetailValidator, v.null()),
  handler: async (ctx, { eventId, personId }) => {
    const event = await ctx.db.get(eventId);
    const membership = await getEventMembershipForPerson(
      ctx,
      eventId,
      personId
    );
    const manager =
      event?.category === 'GROUP' &&
      (await hasEventRoleForPerson(ctx, eventId, personId, 'ORGANIZER'));
    if (!membership && !manager)
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Event membership required',
      });
    return readEventDetail(ctx, eventId, personId);
  },
});
