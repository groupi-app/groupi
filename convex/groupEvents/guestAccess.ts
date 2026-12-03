import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { livePerson } from '../groups/model';
import { membershipFor } from '../groups/policy';
import { canAccessGroupMemberContent } from '../groups/contentAccess';
import { latestDepartureForPerson } from './departures';
import {
  guestRecipientExclusionGeneration,
  hasGuestRecipientRestriction,
} from './guestPolicy';

export async function groupGuestRecipientCanParticipate(
  ctx: QueryCtx | MutationCtx,
  event: Doc<'events'>,
  personId: Id<'persons'>
) {
  if (event.category !== 'GROUP' || !event.groupId) return false;
  if (
    !(await ctx.db.get(event.groupId)) ||
    !(await livePerson(ctx, personId)) ||
    (await hasGuestRecipientRestriction(ctx, event, personId))
  )
    return false;
  const groupMembership = await membershipFor(ctx, event.groupId, personId);
  return (
    !groupMembership ||
    groupMembership.role !== 'MEMBER' ||
    (await canAccessGroupMemberContent(ctx, event.groupId, personId))
  );
}

/** Accepted grants deliberately ignore pending-token expiry and invitation epochs. */
export async function hasCurrentGroupGuestParticipation(
  ctx: QueryCtx | MutationCtx,
  event: Doc<'events'>,
  membership: Doc<'memberships'>
) {
  if (
    event.category !== 'GROUP' ||
    !event.groupId ||
    !membership.groupGuestInviteId ||
    membership.role !== 'ATTENDEE'
  )
    return false;
  const invitation = await ctx.db.get(membership.groupGuestInviteId);
  if (
    !invitation ||
    invitation.eventId !== event._id ||
    membership.eventId !== event._id ||
    invitation.recipientPersonId !== membership.personId ||
    invitation.acceptedMembershipId !== membership._id ||
    invitation.acceptedAt === undefined ||
    invitation.revokedAt !== undefined ||
    !event.allowExternalGuests ||
    invitation.policyEpoch !== (event.guestPolicyEpoch ?? 0) ||
    !(await groupGuestRecipientCanParticipate(ctx, event, membership.personId))
  )
    return false;
  const [departure, generation] = await Promise.all([
    latestDepartureForPerson(ctx, event.groupId, membership.personId),
    guestRecipientExclusionGeneration(ctx, event.groupId, membership.personId),
  ]);
  return (
    invitation.departureId === departure?._id &&
    (invitation.exclusionGeneration ?? 0) === generation
  );
}
