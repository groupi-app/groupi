import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { internal } from '../_generated/api';

export async function departureForMembership(
  ctx: QueryCtx | MutationCtx,
  groupMembershipId: Id<'groupMemberships'>
) {
  return ctx.db
    .query('groupMembershipDepartures')
    .withIndex('by_groupMembershipId', q =>
      q.eq('groupMembershipId', groupMembershipId)
    )
    .unique();
}

export async function latestDepartureForPerson(
  ctx: QueryCtx | MutationCtx,
  groupId: Id<'groups'>,
  personId: Id<'persons'>
) {
  return ctx.db
    .query('groupMembershipDepartures')
    .withIndex('by_groupId_and_personId', q =>
      q.eq('groupId', groupId).eq('personId', personId)
    )
    .order('desc')
    .first();
}

/** Retain only membership identities and their end time for Group Event history.
 * The row ID also fences guest invitations issued after an ordinary departure.
 */
export async function recordGroupMembershipDeparture(
  ctx: MutationCtx,
  membership: Doc<'groupMemberships'>
) {
  const existing = await departureForMembership(ctx, membership._id);
  if (existing) {
    if (existing.cleanup === undefined) {
      await ctx.db.patch(existing._id, { cleanup: 'PENDING' });
      await ctx.scheduler.runAfter(0, internal.groupEvents.retirement.run, {
        departureId: existing._id,
      });
    }
    return existing._id;
  }
  for await (const event of ctx.db
    .query('events')
    .withIndex('by_groupId', q => q.eq('groupId', membership.groupId))) {
    if (event.category === 'GROUP') {
      const departureId = await ctx.db.insert('groupMembershipDepartures', {
        groupId: membership.groupId,
        personId: membership.personId,
        groupMembershipId: membership._id,
        admissionRevision: membership.admissionRevision,
        joinedAt: membership.joinedAt,
        joinedAfterDepartureId: membership.joinedAfterDepartureId,
        endedAt: Date.now(),
        cleanup: 'PENDING',
      });
      await ctx.scheduler.runAfter(0, internal.groupEvents.retirement.run, {
        departureId,
      });
      return departureId;
    }
  }
  return null;
}
