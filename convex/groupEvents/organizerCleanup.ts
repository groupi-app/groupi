import type { MutationCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';

export async function deleteOrganizerOffersForEvent(
  ctx: MutationCtx,
  eventId: Id<'events'>
) {
  for await (const offer of ctx.db
    .query('groupEventOrganizerOffers')
    .withIndex('by_eventId', q => q.eq('eventId', eventId)))
    await ctx.db.delete(offer._id);
}
