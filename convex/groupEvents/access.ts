import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { canAccessGroupMemberContent } from '../groups/contentAccess';
import { livePerson } from '../groups/model';
import { isGroupBanned, membershipFor } from '../groups/policy';

type ReadCtx = QueryCtx | MutationCtx;

/** Derived management authority never creates personal attendance. */
export async function groupEventAccessForPerson(
  ctx: ReadCtx,
  event: Doc<'events'>,
  personId: Id<'persons'>
) {
  if (event.category !== 'GROUP' || !event.groupId) return null;
  const [group, person, groupMembership, banned, eventBan] = await Promise.all([
    ctx.db.get(event.groupId),
    livePerson(ctx, personId),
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
  const eligible =
    isManager ||
    Boolean(
      group &&
        person &&
        groupMembership &&
        !banned &&
        !eventBan &&
        (await canAccessGroupMemberContent(ctx, event.groupId, personId))
    );
  return { group, groupMembership, isManager, eligible };
}

/** A new Group membership cannot revive an earlier Event registration. */
export async function hasCurrentGroupEventParticipation(
  ctx: ReadCtx,
  event: Doc<'events'>,
  membership: Doc<'memberships'>
) {
  if (event.category !== 'GROUP') return true;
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
