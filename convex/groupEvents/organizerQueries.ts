import { v } from 'convex/values';
import { query } from '../_generated/server';
import { getCurrentPerson } from '../auth';
import { getOrganizerOfferForPerson, organizerOfferResult } from './organizers';

export const getOffer = query({
  args: { eventId: v.id('events'), offerId: v.id('groupEventOrganizerOffers') },
  returns: v.union(organizerOfferResult, v.null()),
  handler: async (ctx, { eventId, offerId }) => {
    const person = await getCurrentPerson(ctx);
    return person
      ? getOrganizerOfferForPerson(ctx, person._id, eventId, offerId)
      : null;
  },
});
