import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { getEventMembershipForPerson } from '../auth';
import { requirePerson } from '../groups/model';
import { requireManager } from '../groups/policy';
import { groupEventAccessForPerson } from './access';

export const organizerOfferResult = v.object({
  offerId: v.id('groupEventOrganizerOffers'),
  eventId: v.id('events'),
  recipientId: v.id('persons'),
  status: v.union(
    v.literal('PENDING'),
    v.literal('ACCEPTED'),
    v.literal('DECLINED'),
    v.literal('REVOKED')
  ),
});

function forbidden(message: string): never {
  throw new ConvexError({ code: 'FORBIDDEN', message });
}

async function owningGroupEvent(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<'events'>
) {
  const event = await ctx.db.get(eventId);
  if (event?.category !== 'GROUP' || !event.groupId)
    forbidden('A Group Event is required.');
  return event;
}

async function eligibleParticipant(
  ctx: MutationCtx,
  eventId: Id<'events'>,
  personId: Id<'persons'>
) {
  const event = await owningGroupEvent(ctx, eventId);
  const access = await groupEventAccessForPerson(ctx, event, personId);
  const membership = await getEventMembershipForPerson(ctx, eventId, personId);
  if (!access?.eligible || !access.groupMembership || !membership)
    forbidden('Choose a current Group member who has joined this Event.');
  return { membership, groupMembership: access.groupMembership };
}

function project(offer: Doc<'groupEventOrganizerOffers'>) {
  return {
    offerId: offer._id,
    eventId: offer.eventId,
    recipientId: offer.recipientId,
    status: offer.status,
  };
}

export async function offerOrganizerForPerson(
  ctx: MutationCtx,
  actorId: Id<'persons'>,
  eventId: Id<'events'>,
  recipientId: Id<'persons'>
) {
  const event = await owningGroupEvent(ctx, eventId);
  await requireManager(ctx, event.groupId!, actorId);
  const { membership, groupMembership } = await eligibleParticipant(
    ctx,
    eventId,
    recipientId
  );
  if (membership.role === 'ORGANIZER')
    forbidden('This participant already holds a named Organizer role.');
  const prior = await ctx.db
    .query('groupEventOrganizerOffers')
    .withIndex('by_eventId_and_recipientId', q =>
      q.eq('eventId', eventId).eq('recipientId', recipientId)
    )
    .order('desc')
    .first();
  if (prior?.status === 'PENDING') {
    if (
      prior.membershipId === membership._id &&
      prior.groupMembershipId === groupMembership._id
    )
      return project(prior);
    await ctx.db.patch(prior._id, { status: 'REVOKED', updatedAt: Date.now() });
  }
  const now = Date.now();
  const offerId = await ctx.db.insert('groupEventOrganizerOffers', {
    eventId,
    recipientId,
    offeredById: actorId,
    membershipId: membership._id,
    groupMembershipId: groupMembership._id,
    status: 'PENDING',
    createdAt: now,
    updatedAt: now,
  });
  return { offerId, eventId, recipientId, status: 'PENDING' as const };
}

export async function respondToOrganizerOfferForPerson(
  ctx: MutationCtx,
  actorId: Id<'persons'>,
  eventId: Id<'events'>,
  offerId: Id<'groupEventOrganizerOffers'>,
  decision: 'ACCEPTED' | 'DECLINED'
) {
  await requirePerson(ctx, actorId);
  const offer = await ctx.db.get(offerId);
  if (!offer || offer.eventId !== eventId || offer.recipientId !== actorId)
    forbidden('This Organizer offer is unavailable.');
  if (offer.status !== 'PENDING') {
    if (offer.status === decision) return project(offer);
    forbidden('This Organizer offer is no longer pending.');
  }
  if (decision === 'ACCEPTED') {
    const event = await owningGroupEvent(ctx, eventId);
    await requireManager(ctx, event.groupId!, offer.offeredById);
    const { membership, groupMembership } = await eligibleParticipant(
      ctx,
      eventId,
      actorId
    );
    if (
      offer.membershipId !== membership._id ||
      offer.groupMembershipId !== groupMembership._id
    )
      forbidden('This Organizer offer requires a fresh invitation.');
    await ctx.db.patch(membership._id, {
      role: 'ORGANIZER',
      updatedAt: Date.now(),
    });
  }
  await ctx.db.patch(offerId, { status: decision, updatedAt: Date.now() });
  return project({ ...offer, status: decision });
}

export async function getOrganizerOfferForPerson(
  ctx: QueryCtx,
  actorId: Id<'persons'>,
  eventId: Id<'events'>,
  offerId: Id<'groupEventOrganizerOffers'>
) {
  await requirePerson(ctx, actorId);
  const offer = await ctx.db.get(offerId);
  if (!offer || offer.eventId !== eventId) return null;
  const event = await owningGroupEvent(ctx, eventId);
  if (
    offer.recipientId !== actorId &&
    !(await groupEventAccessForPerson(ctx, event, actorId))?.isManager
  )
    return null;
  return project(offer);
}

export async function getOwnOrganizerOfferForPerson(
  ctx: QueryCtx,
  actorId: Id<'persons'>,
  eventId: Id<'events'>
) {
  await requirePerson(ctx, actorId);
  const event = await ctx.db.get(eventId);
  if (event?.category !== 'GROUP') return null;
  const offer = await ctx.db
    .query('groupEventOrganizerOffers')
    .withIndex('by_eventId_and_recipientId', q =>
      q.eq('eventId', eventId).eq('recipientId', actorId)
    )
    .order('desc')
    .first();
  return offer ? project(offer) : null;
}

export const organizerResignationResult = v.object({
  membershipId: v.id('memberships'),
  role: v.literal('ATTENDEE'),
});

export async function removeNamedOrganizerForPerson(
  ctx: MutationCtx,
  actorId: Id<'persons'>,
  eventId: Id<'events'>,
  personId: Id<'persons'>,
  resign = false
) {
  await requirePerson(ctx, actorId);
  const event = await owningGroupEvent(ctx, eventId);
  if (!resign) await requireManager(ctx, event.groupId!, actorId);
  else if (actorId !== personId)
    forbidden('Only your own role can be resigned.');
  const membership = await ctx.db
    .query('memberships')
    .withIndex('by_person_event', q =>
      q.eq('personId', personId).eq('eventId', eventId)
    )
    .unique();
  if (!membership || membership.role === 'MODERATOR')
    forbidden('A named Organizer role is required.');
  const latestOffer = await ctx.db
    .query('groupEventOrganizerOffers')
    .withIndex('by_eventId_and_recipientId', q =>
      q.eq('eventId', eventId).eq('recipientId', personId)
    )
    .order('desc')
    .first();
  const now = Date.now();
  if (latestOffer)
    await ctx.db.patch(latestOffer._id, { status: 'REVOKED', updatedAt: now });
  await ctx.db.patch(membership._id, { role: 'ATTENDEE', updatedAt: now });
  return { membershipId: membership._id, role: 'ATTENDEE' as const };
}
