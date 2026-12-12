import { v } from 'convex/values';
import { internalMutation } from '../_generated/server';
import type { MutationCtx } from '../_generated/server';
import type { Doc } from '../_generated/dataModel';
import { internal } from '../_generated/api';
import { isEventComplete } from '../events/lifecycle';
import { retireMembershipData } from './retirement';
import { groupMembershipBridgesGuest } from './guestBridge';
import { membershipFor } from '../groups/policy';
import { departureForMembership, latestDepartureForPerson } from './departures';

const batchSize = 10;

export async function queueDisabledGuestRetirement(
  ctx: MutationCtx,
  event: Doc<'events'>
) {
  if (!event.groupId) throw new Error('Group Event association is required.');
  const policyEpoch = event.guestPolicyEpoch ?? 0;
  const previous = await ctx.db
    .query('groupEventGuestRetirements')
    .withIndex('by_eventId_and_kind_and_policyEpoch', q =>
      q
        .eq('eventId', event._id)
        .eq('kind', 'DISABLED')
        .eq('policyEpoch', policyEpoch)
    )
    .unique();
  if (previous) return previous._id;
  const now = Date.now();
  const retirementId = await ctx.db.insert('groupEventGuestRetirements', {
    eventId: event._id,
    groupId: event.groupId,
    kind: 'DISABLED',
    policyEpoch,
    invitationEpoch: event.guestInvitationEpoch ?? 0,
    admissionRevision:
      (await ctx.db.get(event.groupId))?.admissionRevision ?? 0,
    endedAt: now,
    completedAtInvalidation: isEventComplete(event, now),
    cleanup: 'PENDING',
    createdAt: now,
    updatedAt: now,
  });
  await ctx.scheduler.runAfter(0, internal.groupEvents.guestRetirement.run, {
    retirementId,
  });
  return retirementId;
}

export async function queueRevokedGuestRetirement(
  ctx: MutationCtx,
  event: Doc<'events'>,
  invitation: Doc<'groupEventGuestInvites'>
) {
  if (
    !event.groupId ||
    invitation.acceptedAt === undefined ||
    !invitation.acceptedMembershipId ||
    invitation.retirementId ||
    !event.allowExternalGuests ||
    invitation.policyEpoch !== (event.guestPolicyEpoch ?? 0)
  )
    return;
  const now = Date.now();
  const retirementId = await ctx.db.insert('groupEventGuestRetirements', {
    eventId: event._id,
    groupId: event.groupId,
    kind: 'REVOKED',
    inviteId: invitation._id,
    policyEpoch: invitation.policyEpoch,
    invitationEpoch: event.guestInvitationEpoch ?? 0,
    admissionRevision:
      (await ctx.db.get(event.groupId))?.admissionRevision ?? 0,
    endedAt: now,
    completedAtInvalidation: isEventComplete(event, now),
    cleanup: 'PENDING',
    createdAt: now,
    updatedAt: now,
  });
  await ctx.db.patch(invitation._id, { retirementId });
  await ctx.scheduler.runAfter(0, internal.groupEvents.guestRetirement.run, {
    retirementId,
  });
}

async function retireGuestRegistration(
  ctx: MutationCtx,
  job: Doc<'groupEventGuestRetirements'>,
  membership: Doc<'memberships'>
) {
  if (membership.eventId !== job.eventId || !membership.groupGuestInviteId)
    return true;
  const invitation = await ctx.db.get(membership.groupGuestInviteId);
  if (
    !invitation ||
    invitation.eventId !== job.eventId ||
    invitation.policyEpoch !== job.policyEpoch ||
    invitation.acceptedMembershipId !== membership._id ||
    invitation.recipientPersonId !== membership.personId ||
    invitation.acceptedAt === undefined ||
    (job.inviteId && job.inviteId !== invitation._id)
  )
    return true;
  if (membership.groupMembershipId) {
    const groupMembership = await ctx.db.get(membership.groupMembershipId);
    if (
      groupMembership?.groupId === job.groupId &&
      groupMembership.personId === membership.personId
    )
      return true;
    const departure = await departureForMembership(
      ctx,
      membership.groupMembershipId
    );
    if (
      departure?.groupId === job.groupId &&
      departure.personId === membership.personId
    )
      return true;
  }
  const currentGroupMembership = await membershipFor(
    ctx,
    job.groupId,
    membership.personId
  );
  if (
    currentGroupMembership &&
    (await groupMembershipBridgesGuest(ctx, membership, currentGroupMembership))
  ) {
    await ctx.db.patch(membership._id, {
      groupMembershipId: currentGroupMembership._id,
    });
    return true;
  }
  const departure = await latestDepartureForPerson(
    ctx,
    job.groupId,
    membership.personId
  );
  if (
    departure?.joinedAt !== undefined &&
    (await groupMembershipBridgesGuest(ctx, membership, {
      _id: departure.groupMembershipId,
      groupId: departure.groupId,
      personId: departure.personId,
      joinedAt: departure.joinedAt,
      admissionRevision: departure.admissionRevision,
      joinedAfterDepartureId: departure.joinedAfterDepartureId,
    }))
  ) {
    await ctx.db.patch(membership._id, {
      groupMembershipId: departure.groupMembershipId,
    });
    await ctx.db.patch(departure._id, {
      cleanup: 'PENDING',
      cleanupCursor: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.groupEvents.retirement.run, {
      departureId: departure._id,
    });
    return true;
  }
  const source = invitation.retirementId
    ? await ctx.db.get(invitation.retirementId)
    : job;
  if (
    !source ||
    source.eventId !== job.eventId ||
    source.groupId !== job.groupId ||
    source.policyEpoch !== job.policyEpoch
  )
    return true;
  const prior = await ctx.db
    .query('groupEventParticipationHistory')
    .withIndex('by_membershipId', q => q.eq('membershipId', membership._id))
    .unique();
  const preserveHistoricalResponses = prior
    ? prior.disposition === 'COMPLETED'
    : source.completedAtInvalidation;
  if (!prior)
    await ctx.db.insert('groupEventParticipationHistory', {
      membershipId: membership._id,
      guestInviteId: invitation._id,
      guestRetirementId: source._id,
      disposition: source.completedAtInvalidation ? 'COMPLETED' : 'ACTIVE',
      groupId: source.groupId,
      eventId: membership.eventId,
      personId: membership.personId,
      role: membership.role,
      rsvpStatus: membership.rsvpStatus,
      ...(preserveHistoricalResponses && membership.rsvpNote
        ? { rsvpNote: membership.rsvpNote }
        : {}),
      joinedAt: membership._creationTime,
      retiredAt: source.endedAt,
    });
  return retireMembershipData(ctx, membership, preserveHistoricalResponses);
}

export const run = internalMutation({
  args: { retirementId: v.id('groupEventGuestRetirements') },
  returns: v.null(),
  handler: async (ctx, { retirementId }) => {
    const job = await ctx.db.get(retirementId);
    if (!job || job.cleanup === 'COMPLETE') return null;
    const invitation = job.inviteId ? await ctx.db.get(job.inviteId) : null;
    const registration = invitation?.acceptedMembershipId
      ? await ctx.db.get(invitation.acceptedMembershipId)
      : null;
    const registrations = job.inviteId
      ? registration
        ? [registration]
        : []
      : await ctx.db
          .query('memberships')
          .withIndex('by_eventId_and_groupGuestInviteId', q =>
            q.eq('eventId', job.eventId).gt('groupGuestInviteId', job.cursor)
          )
          .take(batchSize + 1);
    const batch = registrations.slice(0, batchSize);
    for (const membership of batch) {
      if (!(await retireGuestRegistration(ctx, job, membership))) {
        await ctx.scheduler.runAfter(
          0,
          internal.groupEvents.guestRetirement.run,
          {
            retirementId,
          }
        );
        return null;
      }
    }
    const complete = registrations.length <= batchSize;
    const now = Date.now();
    await ctx.db.patch(retirementId, {
      cleanup: complete ? 'COMPLETE' : 'PENDING',
      cursor: complete ? undefined : batch[batch.length - 1].groupGuestInviteId,
      updatedAt: now,
      cleanupCompletedAt: complete ? now : undefined,
    });
    if (!complete)
      await ctx.scheduler.runAfter(
        0,
        internal.groupEvents.guestRetirement.run,
        {
          retirementId,
        }
      );
    return null;
  },
});
