import type { Doc } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { guestRecipientExclusionGeneration } from './guestPolicy';

type Admission = Pick<
  Doc<'groupMemberships'>,
  | '_id'
  | 'groupId'
  | 'personId'
  | 'joinedAt'
  | 'admissionRevision'
  | 'joinedAfterDepartureId'
>;

/** Admission is evidence of continuity only while the accepted guest grant was valid. */
export async function groupMembershipBridgesGuest(
  ctx: QueryCtx | MutationCtx,
  membership: Doc<'memberships'>,
  admission: Admission
) {
  if (
    !membership.groupGuestInviteId ||
    membership.groupMembershipId ||
    membership.personId !== admission.personId
  )
    return false;
  const invitation = await ctx.db.get(membership.groupGuestInviteId);
  const event = await ctx.db.get(membership.eventId);
  if (
    !event ||
    event.category !== 'GROUP' ||
    event.groupId !== admission.groupId ||
    !invitation ||
    invitation.eventId !== event._id ||
    invitation.recipientPersonId !== membership.personId ||
    invitation.acceptedMembershipId !== membership._id ||
    invitation.acceptedAt === undefined ||
    invitation.acceptedAt > admission.joinedAt
  )
    return false;
  if (invitation.departureId !== admission.joinedAfterDepartureId) return false;
  if (
    (invitation.exclusionGeneration ?? 0) !==
    (await guestRecipientExclusionGeneration(
      ctx,
      admission.groupId,
      admission.personId
    ))
  )
    return false;
  const disabled = await ctx.db
    .query('groupEventGuestRetirements')
    .withIndex('by_eventId_and_kind_and_policyEpoch', q =>
      q
        .eq('eventId', event._id)
        .eq('kind', 'DISABLED')
        .eq('policyEpoch', invitation.policyEpoch)
    )
    .unique();
  const revoked = invitation.retirementId
    ? await ctx.db.get(invitation.retirementId)
    : null;
  if (invitation.revokedAt !== undefined && !revoked) return false;
  if (
    (!event.allowExternalGuests ||
      invitation.policyEpoch !== (event.guestPolicyEpoch ?? 0)) &&
    !disabled
  )
    return false;
  for (const invalidation of [disabled, revoked]) {
    if (!invalidation) continue;
    if (
      invalidation.admissionRevision !== undefined &&
      admission.admissionRevision !== undefined
    ) {
      if (admission.admissionRevision > invalidation.admissionRevision)
        return false;
    } else if (admission.joinedAt >= invalidation.endedAt) return false;
  }
  return true;
}
