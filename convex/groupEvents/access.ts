import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { canAccessGroupMemberContent } from '../groups/contentAccess';
import { livePerson } from '../groups/model';
import { isGroupBanned, membershipFor } from '../groups/policy';
import { isEventComplete } from '../events/lifecycle';
import { departureForMembership } from './departures';
import { hasCurrentGroupGuestParticipation } from './guestAccess';

type ReadCtx = QueryCtx | MutationCtx;

/** Derived management authority never creates personal attendance. */
export async function groupEventAccessForPerson(
  ctx: ReadCtx,
  event: Doc<'events'>,
  personId: Id<'persons'>
) {
  if (event.category !== 'GROUP' || !event.groupId) return null;
  const person = await livePerson(ctx, personId);
  const [group, groupMembership, banned, eventBan] = await Promise.all([
    ctx.db.get(event.groupId),
    membershipFor(ctx, event.groupId, personId),
    isGroupBanned(ctx, event.groupId, personId),
    ctx.db
      .query('eventBans')
      .withIndex('by_person_event', q =>
        q.eq('personId', personId).eq('eventId', event._id)
      )
      .unique(),
  ]);
  const isManager = Boolean(
    group &&
      person &&
      groupMembership &&
      !banned &&
      groupMembership.role !== 'MEMBER'
  );
  let eligible =
    isManager ||
    Boolean(
      group &&
        person &&
        groupMembership &&
        !banned &&
        !eventBan &&
        (await canAccessGroupMemberContent(ctx, event.groupId, personId))
    );
  if (!eligible && group && person && !banned && !eventBan) {
    const registration = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', personId).eq('eventId', event._id)
      )
      .unique();
    eligible = Boolean(
      registration &&
        (await hasCurrentGroupGuestParticipation(ctx, event, registration))
    );
  }
  return { group, groupMembership, isManager, eligible };
}

/** A new Group membership cannot revive an earlier Event registration. */
export async function hasCurrentGroupEventParticipation(
  ctx: ReadCtx,
  event: Doc<'events'>,
  membership: Doc<'memberships'>
) {
  if (event.category !== 'GROUP') return true;
  if (
    membership.groupGuestInviteId &&
    (await hasCurrentGroupGuestParticipation(ctx, event, membership))
  )
    return true;
  const access = await groupEventAccessForPerson(
    ctx,
    event,
    membership.personId
  );
  return Boolean(
    access?.eligible &&
      access.groupMembership &&
      membership.groupMembershipId === access.groupMembership._id
  );
}

/** Historical reading never supplies participation or management authority. */
export async function canReadGroupEventHistory(
  ctx: ReadCtx,
  event: Doc<'events'>,
  personId: Id<'persons'>
) {
  if (event.category !== 'GROUP' || !event.groupId) return false;
  const now = Date.now();
  if (!isEventComplete(event, now) || !(await livePerson(ctx, personId)))
    return false;
  const membership = await ctx.db
    .query('memberships')
    .withIndex('by_person_event', q =>
      q.eq('personId', personId).eq('eventId', event._id)
    )
    .unique();
  if (!membership?.groupMembershipId) return false;
  const eventBan = await ctx.db
    .query('eventBans')
    .withIndex('by_person_event', q =>
      q.eq('personId', personId).eq('eventId', event._id)
    )
    .unique();
  if (eventBan) return false;
  const ended = await departureForMembership(ctx, membership.groupMembershipId);
  if (ended) {
    if (ended.groupId !== event.groupId || ended.personId !== personId)
      return false;
    return (
      (event.completedAt !== undefined && event.completedAt <= ended.endedAt) ||
      isEventComplete({ ...event, completedAt: undefined }, ended.endedAt)
    );
  }
  return hasCurrentGroupEventParticipation(ctx, event, membership);
}
