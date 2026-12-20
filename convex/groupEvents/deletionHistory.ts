import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import {
  internalMutation,
  type MutationCtx,
  type QueryCtx,
} from '../_generated/server';
import { internal } from '../_generated/api';
import { latestDepartureForPerson } from './departures';
import { isEventComplete } from '../events/lifecycle';

/** Called only within atomic Group deletion, before its source facts are erased. */
export async function saveDeletedGroupHistoryRestriction(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  personId: Id<'persons'>,
  fields: Partial<
    Omit<
      Doc<'groupEventHistoryRestrictions'>,
      '_id' | '_creationTime' | 'groupId' | 'personId'
    >
  >
) {
  const existing = await ctx.db
    .query('groupEventHistoryRestrictions')
    .withIndex('by_groupId_and_personId', q =>
      q.eq('groupId', groupId).eq('personId', personId)
    )
    .unique();
  if (existing) await ctx.db.patch(existing._id, fields);
  else
    await ctx.db.insert('groupEventHistoryRestrictions', {
      groupId,
      personId,
      ...fields,
    });
}

/** This evidence authorizes completed logistics only, never active Event access. */
export async function canReadDeletedGroupGuestHistory(
  ctx: QueryCtx | MutationCtx,
  event: Doc<'events'>,
  membership: Doc<'memberships'>
) {
  const groupId = event.groupId;
  if (
    !groupId ||
    event.groupDeletedAt === undefined ||
    !isEventComplete(event, event.groupDeletedAt) ||
    (await ctx.db.get(groupId)) ||
    membership.eventId !== event._id ||
    membership.role !== 'ATTENDEE' ||
    !membership.groupGuestInviteId
  )
    return false;
  const invitation = await ctx.db.get(membership.groupGuestInviteId);
  if (
    !invitation ||
    invitation.eventId !== event._id ||
    invitation.recipientPersonId !== membership.personId ||
    invitation.acceptedMembershipId !== membership._id ||
    invitation.acceptedAt === undefined ||
    invitation.acceptedAt > event.groupDeletedAt ||
    invitation.revokedAt !== undefined ||
    !event.allowExternalGuests ||
    invitation.policyEpoch !== (event.guestPolicyEpoch ?? 0)
  )
    return false;
  const restriction = await ctx.db
    .query('groupEventHistoryRestrictions')
    .withIndex('by_groupId_and_personId', q =>
      q.eq('groupId', groupId).eq('personId', membership.personId)
    )
    .unique();
  if (
    restriction?.groupBanActive ||
    restriction?.memberContentDenied ||
    (restriction?.exclusionGeneration ?? 0) !==
      (invitation.exclusionGeneration ?? 0)
  )
    return false;
  const departureId = restriction?.hadGroupMembership
    ? restriction.priorDepartureId
    : (await latestDepartureForPerson(ctx, groupId, membership.personId))?._id;
  return invitation.departureId === departureId;
}

/** Event deletion starts bounded cleanup only for a recorded deleted owning Group. */
export async function removeDeletedGroupHistoryForEvent(
  ctx: MutationCtx,
  eventId: Id<'events'>
) {
  const event = await ctx.db.get(eventId);
  if (!event?.groupId || event.groupDeletedAt === undefined) return;
  const groupId = event.groupId;
  const first = await ctx.db
    .query('groupEventHistoryRestrictions')
    .withIndex('by_groupId', q => q.eq('groupId', groupId))
    .first();
  if (!first) return;
  await ctx.scheduler.runAfter(
    0,
    internal.groupEvents.deletionHistory.cleanupGroup,
    { groupId }
  );
}

export const cleanupGroup = internalMutation({
  args: { groupId: v.id('groups'), eventCursor: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { groupId, eventCursor }) => {
    if (await ctx.db.get(groupId)) return null;
    const events = await ctx.db
      .query('events')
      .withIndex('by_groupId', q => q.eq('groupId', groupId))
      .paginate({ numItems: 25, cursor: eventCursor ?? null });
    if (events.page.some(event => event.category === 'GROUP')) return null;
    if (!events.isDone) {
      await ctx.scheduler.runAfter(
        0,
        internal.groupEvents.deletionHistory.cleanupGroup,
        { groupId, eventCursor: events.continueCursor }
      );
      return null;
    }
    const rows = await ctx.db
      .query('groupEventHistoryRestrictions')
      .withIndex('by_groupId', q => q.eq('groupId', groupId))
      .take(26);
    for (const row of rows.slice(0, 25)) await ctx.db.delete(row._id);
    if (rows.length > 25)
      await ctx.scheduler.runAfter(
        0,
        internal.groupEvents.deletionHistory.cleanupGroup,
        { groupId, eventCursor }
      );
    return null;
  },
});

export async function queueDeletedGroupHistoryCleanupForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>
) {
  const first = await ctx.db
    .query('groupEventHistoryRestrictions')
    .withIndex('by_personId', q => q.eq('personId', personId))
    .first();
  if (!first) return;
  await ctx.scheduler.runAfter(
    0,
    internal.groupEvents.deletionHistory.cleanupPerson,
    { personId }
  );
}

export const cleanupPerson = internalMutation({
  args: { personId: v.id('persons') },
  returns: v.null(),
  handler: async (ctx, { personId }) => {
    if (await ctx.db.get(personId)) return null;
    const rows = await ctx.db
      .query('groupEventHistoryRestrictions')
      .withIndex('by_personId', q => q.eq('personId', personId))
      .take(26);
    for (const row of rows.slice(0, 25)) await ctx.db.delete(row._id);
    if (rows.length > 25)
      await ctx.scheduler.runAfter(
        0,
        internal.groupEvents.deletionHistory.cleanupPerson,
        { personId }
      );
    return null;
  },
});
