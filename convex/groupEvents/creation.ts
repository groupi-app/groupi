import { ConvexError, v } from 'convex/values';
import { internalMutation } from '../_generated/server';
import { requirePerson } from '../groups/model';
import { createEventArgs, createEventForPerson } from '../events/writes';

/** Internal adapter until all Group Event access and lifecycle contracts are ready. */
export const create = internalMutation({
  args: {
    personId: v.id('persons'),
    userId: v.string(),
    groupId: v.id('groups'),
    event: createEventArgs,
  },
  returns: v.object({
    eventId: v.id('events'),
    membershipId: v.id('memberships'),
  }),
  handler: async (ctx, { personId, userId, groupId, event }) => {
    const actor = await requirePerson(ctx, personId);
    if (actor.person.userId !== userId)
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Account identity does not match.',
      });
    const created = await createEventForPerson(ctx, personId, event, groupId);
    return { eventId: created.eventId, membershipId: created.membershipId };
  },
});
