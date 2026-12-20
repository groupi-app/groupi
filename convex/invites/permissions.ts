import { requireNoEventExclusion } from '../groups/exclusions';
import { ConvexError } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx, MutationCtx } from '../_generated/server';
import { resolveEventPermissions } from '../auth';

export function inviteError(
  code: 'NOT_FOUND' | 'FORBIDDEN' | 'VALIDATION_ERROR' | 'INVITE_UNAVAILABLE',
  message: string
): never {
  throw new ConvexError({ code, message });
}
export async function requireIndependentEventInvitations(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<'events'>
) {
  const event = await ctx.db.get(eventId);
  if (!event) inviteError('NOT_FOUND', 'Event not found');
  if (event.category === 'GROUP')
    inviteError(
      'FORBIDDEN',
      'Group Events require a recipient-bound guest invitation'
    );
}
export async function requireInvitePermission(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<'events'>,
  personId: Id<'persons'>
) {
  await requireNoEventExclusion(ctx, eventId, personId);
  const membership = await ctx.db
    .query('memberships')
    .withIndex('by_person_event', q =>
      q.eq('personId', personId).eq('eventId', eventId)
    )
    .unique();
  const event = await ctx.db.get(eventId);
  if (!event || !membership)
    inviteError('FORBIDDEN', 'Event membership required');
  const level = resolveEventPermissions(event).inviteMembers;
  if (!canInviteMembers(event, membership.role))
    inviteError(
      'FORBIDDEN',
      `Permission denied: this action requires ${level === 'EVERYONE' ? 'event membership' : `${level} role`}`
    );
  return membership;
}

export function canInviteMembers(
  event: Doc<'events'>,
  role: Doc<'memberships'>['role']
) {
  const ranks = { EVERYONE: 1, ATTENDEE: 1, MODERATOR: 2, ORGANIZER: 3 };
  return ranks[role] >= ranks[resolveEventPermissions(event).inviteMembers];
}
