import { requireGroupMemberContent } from '../groups/contentAccess';
import { membershipFor } from '../groups/policy';
import { requireNoEventExclusion } from '../groups/exclusions';
import { getEventMembershipForPerson, hasEventRoleForPerson } from '../auth';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import { ConvexError } from 'convex/values';
export async function requireDiscussionRole(
  ctx: MutationCtx | QueryCtx,
  eventId: Id<'events'>,
  personId: Id<'persons'>,
  role: 'ATTENDEE' | 'MODERATOR' | 'ORGANIZER',
  deniedMessage = 'You do not have permission for this event content.'
) {
  const event = await ctx.db.get(eventId);
  if (event?.category !== 'GROUP')
    await requireNoEventExclusion(ctx, eventId, personId);

  const membership = await getEventMembershipForPerson(ctx, eventId, personId);
  const organizer = await hasEventRoleForPerson(
    ctx,
    eventId,
    personId,
    'ORGANIZER'
  );
  const effectiveRole = organizer ? 'ORGANIZER' : membership?.role;
  const rank = { ATTENDEE: 1, MODERATOR: 2, ORGANIZER: 3 };
  if (!effectiveRole || rank[effectiveRole] < rank[role])
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: deniedMessage,
    });
  return { role: effectiveRole, membership };
}

export type DiscussionParent = {
  eventId?: Id<'events'>;
  groupId?: Id<'groups'>;
};
/** Stored canonical posts have exactly one parent; legacy Event rows already satisfy this. */
export function discussionParent(parent: DiscussionParent) {
  if (Boolean(parent.eventId) === Boolean(parent.groupId))
    throw new ConvexError({
      code: 'VALIDATION_ERROR',
      message: 'A post must have exactly one Event or Group parent.',
    });
  return parent.eventId
    ? { eventId: parent.eventId }
    : { groupId: parent.groupId! };
}
export function requireEventPost<T extends DiscussionParent>(post: T) {
  if (!post.eventId || post.groupId)
    throw new ConvexError({
      code: 'NOT_FOUND',
      message: 'Event post not found.',
    });
  return { ...post, eventId: post.eventId };
}
export async function requireDiscussionParent(
  ctx: MutationCtx | QueryCtx,
  parent: DiscussionParent,
  personId: Id<'persons'>
) {
  const owner = discussionParent(parent);
  if (owner.eventId)
    return requireDiscussionRole(ctx, owner.eventId, personId, 'ATTENDEE');
  await requireGroupMemberContent(ctx, owner.groupId!, personId);
  return null;
}
export async function discussionPermissions(
  ctx: MutationCtx | QueryCtx,
  parent: DiscussionParent,
  personId: Id<'persons'>
) {
  const membership = await requireDiscussionParent(ctx, parent, personId);
  if (parent.eventId)
    return {
      membershipId: membership!.membership?._id,
      canManage: membership!.role !== 'ATTENDEE',
    };
  const member = await membershipFor(ctx, parent.groupId!, personId);
  return {
    membershipId: undefined,
    canManage: member?.role === 'OWNER' || member?.role === 'MODERATOR',
  };
}
