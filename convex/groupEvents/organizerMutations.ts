import { v } from 'convex/values';
import { mutation } from '../_generated/server';
import { requireAuth } from '../auth';
import {
  organizerOfferResult,
  offerOrganizerForPerson,
  respondToOrganizerOfferForPerson,
  removeNamedOrganizerForPerson,
  organizerResignationResult,
} from './organizers';

export const offer = mutation({
  args: { eventId: v.id('events'), recipientId: v.id('persons') },
  returns: organizerOfferResult,
  handler: async (ctx, { eventId, recipientId }) => {
    const { person } = await requireAuth(ctx);
    return offerOrganizerForPerson(ctx, person._id, eventId, recipientId);
  },
});

export const respond = mutation({
  args: {
    eventId: v.id('events'),
    offerId: v.id('groupEventOrganizerOffers'),
    decision: v.union(v.literal('ACCEPTED'), v.literal('DECLINED')),
  },
  returns: organizerOfferResult,
  handler: async (ctx, { eventId, offerId, decision }) => {
    const { person } = await requireAuth(ctx);
    return respondToOrganizerOfferForPerson(
      ctx,
      person._id,
      eventId,
      offerId,
      decision
    );
  },
});

export const revoke = mutation({
  args: { eventId: v.id('events'), personId: v.id('persons') },
  returns: organizerResignationResult,
  handler: async (ctx, { eventId, personId }) => {
    const { person } = await requireAuth(ctx);
    return removeNamedOrganizerForPerson(ctx, person._id, eventId, personId);
  },
});

export const resign = mutation({
  args: { eventId: v.id('events') },
  returns: organizerResignationResult,
  handler: async (ctx, { eventId }) => {
    const { person } = await requireAuth(ctx);
    return removeNamedOrganizerForPerson(
      ctx,
      person._id,
      eventId,
      person._id,
      true
    );
  },
});
