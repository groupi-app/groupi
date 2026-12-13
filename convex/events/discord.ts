import { classifyEventLifecycle } from '@groupi/shared/utils';
import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { isEventExcludedForPerson } from '../groups/exclusions';

export const discordEventSummary = v.object({
  id: v.id('events'),
  title: v.string(),
  startsAt: v.union(v.number(), v.null()),
});

export async function listDiscordEvents(
  ctx: QueryCtx | MutationCtx,
  personId: Id<'persons'>
) {
  const now = Date.now();
  const memberships = await ctx.db
    .query('memberships')
    .withIndex('by_person', q => q.eq('personId', personId))
    .collect();
  const events = await Promise.all(
    memberships.map(async ({ eventId }) => {
      const event = await ctx.db.get(eventId);
      if (
        !event ||
        (await isEventExcludedForPerson(ctx, eventId, personId, now))
      )
        return null;
      const options =
        event.chosenDateTime == null
          ? await ctx.db
              .query('potentialDateTimes')
              .withIndex('by_event', q => q.eq('eventId', eventId))
              .collect()
          : [];
      if (
        classifyEventLifecycle(
          { ...event, potentialDateTimes: options },
          now
        ) !== 'UPCOMING'
      )
        return null;
      return {
        id: eventId,
        title: event.title,
        startsAt: event.chosenDateTime ?? null,
      };
    })
  );
  return events
    .filter(event => event !== null)
    .sort(
      (first, second) =>
        (first.startsAt ?? Infinity) - (second.startsAt ?? Infinity) ||
        first.title.localeCompare(second.title)
    );
}
