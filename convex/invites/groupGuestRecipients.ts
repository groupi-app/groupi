import { v } from 'convex/values';
import { internalMutation } from '../_generated/server';
import { authComponent, type AuthUserId } from '../auth';

/** Identity binding only. This operation grants no Event access or participation. */
export const bindForPerson = internalMutation({
  args: { personId: v.id('persons'), token: v.string() },
  returns: v.object({ bound: v.boolean() }),
  handler: async (ctx, { personId, token }) => {
    const invitation = await ctx.db
      .query('groupEventGuestInvites')
      .withIndex('by_token', q => q.eq('token', token))
      .unique();
    if (!invitation) return { bound: false };
    const event = await ctx.db.get(invitation.eventId);
    if (
      !event ||
      event.category !== 'GROUP' ||
      !event.groupId ||
      !event.allowExternalGuests ||
      invitation.policyEpoch !== (event.guestPolicyEpoch ?? 0) ||
      invitation.revokedAt !== undefined ||
      (invitation.expiresAt !== undefined && invitation.expiresAt <= Date.now())
    )
      return { bound: false };
    if (!(await ctx.db.get(event.groupId))) return { bound: false };
    const person = await ctx.db.get(personId);
    if (!person) return { bound: false };
    const user = await authComponent.getAnyUserById(
      ctx,
      person.userId as AuthUserId
    );
    if (
      !user ||
      (user.banned && (user.banExpires == null || user.banExpires > Date.now()))
    )
      return { bound: false };
    if (invitation.recipientPersonId !== undefined)
      return { bound: invitation.recipientPersonId === personId };
    if (
      !user.emailVerified ||
      user.email.trim().toLowerCase() !== invitation.recipientEmail
    )
      return { bound: false };
    await ctx.db.patch(invitation._id, {
      recipientPersonId: personId,
      updatedAt: Date.now(),
    });
    return { bound: true };
  },
});
