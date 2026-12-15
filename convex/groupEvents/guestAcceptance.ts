import { ConvexError, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import { admitAttendeeForPerson } from '../events/management';

export const guestAcceptanceResult = v.object({
  eventId: v.id('events'),
  membershipId: v.id('memberships'),
  role: v.union(
    v.literal('ATTENDEE'),
    v.literal('MODERATOR'),
    v.literal('ORGANIZER')
  ),
  rsvpStatus: v.union(
    v.literal('PENDING'),
    v.literal('YES'),
    v.literal('NO'),
    v.literal('MAYBE')
  ),
});

export async function acceptGuestInvitationForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  token: string
) {
  const invitation = await ctx.db
    .query('groupEventGuestInvites')
    .withIndex('by_token', q => q.eq('token', token))
    .unique();
  if (!invitation)
    throw new ConvexError({
      code: 'INVITE_UNAVAILABLE',
      message: 'Invitation is unavailable.',
    });
  const result = await admitAttendeeForPerson(
    ctx,
    personId,
    invitation.eventId,
    undefined,
    invitation._id
  );
  const membership = await ctx.db.get(result.membershipId);
  if (!membership)
    throw new Error('Accepted guest registration was not found.');
  return {
    eventId: membership.eventId,
    membershipId: membership._id,
    role: membership.role,
    rsvpStatus: membership.rsvpStatus,
  };
}
