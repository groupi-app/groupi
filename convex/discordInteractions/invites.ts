import { ConvexError, v } from 'convex/values';
import { internalMutation } from '../_generated/server';
import { requireInvitePermission } from '../invites/permissions';
import { createInviteForPerson } from '../invites/writes';
import { resolveDiscordPerson } from './identity';

const command = 'event invite';

export const create = internalMutation({
  args: {
    discordUserId: v.string(),
    interactionId: v.string(),
    selectedEvent: v.string(),
    expiresAt: v.optional(v.number()),
    usesTotal: v.optional(v.number()),
  },
  returns: v.union(
    v.object({
      status: v.literal('created'),
      title: v.string(),
      token: v.string(),
    }),
    v.object({ status: v.literal('unlinked') }),
    v.object({ status: v.literal('unavailable') })
  ),
  handler: async (
    ctx,
    { discordUserId, interactionId, selectedEvent, expiresAt, usesTotal }
  ) => {
    const person = await resolveDiscordPerson(ctx, discordUserId);
    if (!person) return { status: 'unlinked' as const };
    const eventId = ctx.db.normalizeId('events', selectedEvent);
    const event = eventId && (await ctx.db.get(eventId));
    if (!event || event.category === 'GROUP')
      return { status: 'unavailable' as const };

    const receipt = await ctx.db
      .query('discordInteractionReceipts')
      .withIndex('by_interaction_id', q => q.eq('interactionId', interactionId))
      .unique();

    try {
      if (receipt) {
        if (receipt.command !== command || receipt.personId !== person._id)
          return { status: 'unavailable' as const };
        const inviteId = ctx.db.normalizeId('invites', receipt.result);
        const invite = inviteId && (await ctx.db.get(inviteId));
        if (!invite || invite.eventId !== event._id)
          return { status: 'unavailable' as const };
        await requireInvitePermission(ctx, event._id, person._id);
        return {
          status: 'created' as const,
          title: event.title,
          token: invite.token,
        };
      }

      const { invite } = await createInviteForPerson(ctx, person._id, {
        eventId: event._id,
        expiresAt,
        usesTotal,
      });
      await ctx.db.insert('discordInteractionReceipts', {
        interactionId,
        personId: person._id,
        command,
        result: invite.id,
      });
      return {
        status: 'created' as const,
        title: event.title,
        token: invite.token,
      };
    } catch (error) {
      if (!(error instanceof ConvexError)) throw error;
      return { status: 'unavailable' as const };
    }
  },
});
