import { v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import { livePerson } from '../groups/model';
import { getEventMembershipForPerson } from '../auth';
import { bindGuestRecipientForPerson } from '../invites/groupGuestRecipients';
import { groupGuestRecipientCanParticipate } from './guestAccess';

const essentialLogistics = v.object({
  eventId: v.id('events'),
  title: v.string(),
  description: v.union(v.string(), v.null()),
  location: v.union(v.string(), v.null()),
  chosenDateTime: v.union(v.number(), v.null()),
  chosenEndDateTime: v.union(v.number(), v.null()),
  timezone: v.string(),
});

export const guestPreviewResult = v.union(
  v.object({ state: v.literal('UNAVAILABLE') }),
  v.object({ state: v.literal('READY'), event: essentialLogistics }),
  v.object({
    state: v.literal('JOINED'),
    event: essentialLogistics,
    rsvpStatus: v.union(
      v.literal('PENDING'),
      v.literal('YES'),
      v.literal('NO'),
      v.literal('MAYBE')
    ),
  })
);

/** Verification binds a single recipient, but never joins an Event or changes RSVP. */
export async function verifyGuestPreviewForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  token: string
) {
  const unavailable = { state: 'UNAVAILABLE' as const };
  const actor = await livePerson(ctx, personId);
  if (!actor) return unavailable;
  const invitation = await ctx.db
    .query('groupEventGuestInvites')
    .withIndex('by_token', q => q.eq('token', token))
    .unique();
  if (!invitation) return unavailable;
  const event = await ctx.db.get(invitation.eventId);
  if (!event || event.category !== 'GROUP') return unavailable;
  const logistics = {
    eventId: event._id,
    title: event.title,
    description: event.description ?? null,
    location: event.location ?? null,
    chosenDateTime: event.chosenDateTime ?? null,
    chosenEndDateTime: event.chosenEndDateTime ?? null,
    timezone: event.timezone,
  };
  if (invitation.acceptedAt !== undefined) {
    if (invitation.recipientPersonId !== personId) return unavailable;
    const membership = await getEventMembershipForPerson(
      ctx,
      event._id,
      personId
    );
    if (!membership || membership._id !== invitation.acceptedMembershipId)
      return unavailable;
    return {
      state: 'JOINED' as const,
      event: logistics,
      rsvpStatus: membership.rsvpStatus,
    };
  }
  if (
    !actor.user.emailVerified ||
    !(await bindGuestRecipientForPerson(ctx, personId, token)).bound ||
    !(await groupGuestRecipientCanParticipate(ctx, event, personId))
  )
    return unavailable;
  return { state: 'READY' as const, event: logistics };
}
