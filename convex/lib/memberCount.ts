import { getEventMembershipForPerson } from '../auth';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';

export async function getOrComputeMemberCount(
  ctx: MutationCtx | QueryCtx,
  eventId: Id<'events'>,
  event: Doc<'events'>
): Promise<number> {
  if (event.category === 'GROUP')
    return (await getEffectiveEventMemberships(ctx, event)).length;
  if (event.memberCount !== undefined) {
    return event.memberCount;
  }
  const memberships = await ctx.db
    .query('memberships')
    .withIndex('by_event', q => q.eq('eventId', eventId))
    .collect();
  return memberships.length;
}

/** Reads active participation through the current Group membership barrier. */
export async function getEffectiveEventMemberships(
  ctx: MutationCtx | QueryCtx,
  event: Doc<'events'>,
  sourceMemberships?: Doc<'memberships'>[]
) {
  const memberships =
    sourceMemberships ??
    (await ctx.db
      .query('memberships')
      .withIndex('by_event', q => q.eq('eventId', event._id))
      .collect());
  if (event.category !== 'GROUP') return memberships;
  const effective = [];
  for (const membership of memberships) {
    const current = await getEventMembershipForPerson(
      ctx,
      event._id,
      membership.personId
    );
    if (current) effective.push(current);
  }
  return effective;
}
