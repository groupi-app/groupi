import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';

function exclusionForPerson(
  ctx: QueryCtx | MutationCtx,
  groupId: Id<'groups'>,
  personId: Id<'persons'>
) {
  return ctx.db
    .query('communityExclusions')
    .withIndex('by_group_person', q =>
      q.eq('groupId', groupId).eq('personId', personId)
    )
    .unique();
}

export async function guestRecipientExclusionGeneration(
  ctx: QueryCtx | MutationCtx,
  groupId: Id<'groups'>,
  personId: Id<'persons'>
) {
  return (await exclusionForPerson(ctx, groupId, personId))?.generation ?? 0;
}

/** These reads never call Event access helpers, so accepted guest access cannot recurse. */
export async function hasGuestRecipientRestriction(
  ctx: QueryCtx | MutationCtx,
  event: Doc<'events'>,
  personId: Id<'persons'>
) {
  const groupId = event.groupId;
  if (!groupId) return true;
  const [groupBan, exclusion, eventBan] = await Promise.all([
    ctx.db
      .query('groupBans')
      .withIndex('by_groupId_and_personId', q =>
        q.eq('groupId', groupId).eq('personId', personId)
      )
      .unique(),
    exclusionForPerson(ctx, groupId, personId),
    ctx.db
      .query('eventBans')
      .withIndex('by_person_event', q =>
        q.eq('personId', personId).eq('eventId', event._id)
      )
      .unique(),
  ]);
  return Boolean(groupBan?.active || exclusion?.active || eventBan);
}
