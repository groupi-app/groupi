import { classifyEventLifecycle } from '@groupi/shared/utils';
import { v } from 'convex/values';
import { internalMutation } from '../_generated/server';
import { updateRSVPForPerson } from '../events/scheduling';
import { isEventExcludedForPerson } from '../groups/exclusions';
import { resolveDiscordPerson } from './identity';
import { rsvpDateKey } from './rsvpControls';

export const save = internalMutation({
  args: {
    discordUserId: v.string(),
    interactionId: v.string(),
    eventId: v.string(),
    expectedDateKey: v.optional(v.string()),
    answer: v.union(v.literal('YES'), v.literal('MAYBE'), v.literal('NO')),
  },
  returns: v.union(
    v.null(),
    v.literal('unlinked'),
    v.object({
      status: v.union(v.literal('saved'), v.literal('dateChanged')),
      eventId: v.id('events'),
      startsAt: v.number(),
      endsAt: v.optional(v.number()),
      dateKey: v.string(),
    })
  ),
  handler: async (
    ctx,
    { discordUserId, interactionId, eventId, expectedDateKey, answer }
  ) => {
    const person = await resolveDiscordPerson(ctx, discordUserId);
    const normalizedId = ctx.db.normalizeId('events', eventId);
    if (!person) return 'unlinked';
    if (!normalizedId) return null;

    const [event, membership, excluded] = await Promise.all([
      ctx.db.get(normalizedId),
      ctx.db
        .query('memberships')
        .withIndex('by_person_event', q =>
          q.eq('personId', person._id).eq('eventId', normalizedId)
        )
        .first(),
      isEventExcludedForPerson(ctx, normalizedId, person._id),
    ]);
    if (
      !event ||
      !membership ||
      excluded ||
      event.chosenDateTime == null ||
      classifyEventLifecycle(event, Date.now()) !== 'UPCOMING'
    )
      return null;

    const date = {
      eventId: normalizedId,
      startsAt: event.chosenDateTime,
      endsAt: event.chosenEndDateTime,
      dateKey: rsvpDateKey(event.chosenDateTime, event.chosenEndDateTime),
    };
    if (expectedDateKey !== undefined && expectedDateKey !== date.dateKey)
      return { ...date, status: 'dateChanged' as const };

    const saved = { ...date, status: 'saved' as const };
    const result = `${normalizedId}:${answer}`;
    const receipt = await ctx.db
      .query('discordInteractionReceipts')
      .withIndex('by_interaction_id', q => q.eq('interactionId', interactionId))
      .unique();
    if (receipt)
      return receipt.personId === person._id &&
        receipt.command === 'rsvp' &&
        receipt.result === result
        ? saved
        : null;

    await updateRSVPForPerson(ctx, person._id, {
      eventId: normalizedId,
      rsvpStatus: answer,
      rsvpNote: membership.rsvpNote,
    });
    await ctx.db.insert('discordInteractionReceipts', {
      personId: person._id,
      interactionId,
      command: 'rsvp',
      result,
    });
    return saved;
  },
});
