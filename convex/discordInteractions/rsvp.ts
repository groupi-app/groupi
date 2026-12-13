import { classifyEventLifecycle } from '@groupi/shared/utils';
import { v } from 'convex/values';
import { internalMutation, internalQuery } from '../_generated/server';
import { listDiscordEvents } from '../events/discord';
import { updateRSVPForPerson } from '../events/scheduling';
import { isEventExcludedForPerson } from '../groups/exclusions';
import { resolveDiscordPerson } from './identity';

export const save = internalMutation({
  args: {
    discordUserId: v.string(),
    interactionId: v.string(),
    eventId: v.string(),
    answer: v.union(v.literal('YES'), v.literal('MAYBE'), v.literal('NO')),
  },
  returns: v.union(v.id('events'), v.null()),
  handler: async (ctx, { discordUserId, interactionId, eventId, answer }) => {
    const person = await resolveDiscordPerson(ctx, discordUserId);
    const normalizedId = ctx.db.normalizeId('events', eventId);
    if (!person || !normalizedId) return null;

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

    const result = `${normalizedId}:${answer}`;
    const receipt = await ctx.db
      .query('discordInteractionReceipts')
      .withIndex('by_interaction_id', q => q.eq('interactionId', interactionId))
      .unique();
    if (receipt)
      return receipt.personId === person._id &&
        receipt.command === 'rsvp' &&
        receipt.result === result
        ? normalizedId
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
    return normalizedId;
  },
});

export const autocomplete = internalQuery({
  args: { discordUserId: v.string(), search: v.string() },
  returns: v.array(v.object({ name: v.string(), value: v.id('events') })),
  handler: async (ctx, { discordUserId, search }) => {
    const person = await resolveDiscordPerson(ctx, discordUserId);
    if (!person) return [];

    const filter = search.trim().toLowerCase();
    const events = await listDiscordEvents(ctx, person._id);
    return events
      .filter(
        event =>
          event.startsAt !== null && event.title.toLowerCase().includes(filter)
      )
      .slice(0, 25)
      .map(event => ({
        name:
          Array.from(event.title.trim()).slice(0, 100).join('') ||
          'Untitled event',
        value: event.id,
      }));
  },
});
