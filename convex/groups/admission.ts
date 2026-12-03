import { latestDepartureForPerson } from '../groupEvents/departures';
import { internal } from '../_generated/api';
import { resetPreferenceFor } from './announcementPreferenceModel';
import { ConvexError } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import { canEnterGroup, membershipFor } from './policy';
/** Shared atomic admission; onboarding access is computed after membership exists. */
export async function admitGroupMember(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  personId: Id<'persons'>
) {
  if (!(await canEnterGroup(ctx, groupId, personId)))
    throw new ConvexError({
      code: 'RECIPIENT_UNAVAILABLE',
      message: 'This person or Group is unavailable.',
    });
  const existing = await membershipFor(ctx, groupId, personId);
  if (existing) return { membershipId: existing._id, created: false };
  const group = await ctx.db.get(groupId);
  if (!group)
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Group not found.' });
  await resetPreferenceFor(ctx, groupId, personId);
  const admissionRevision = (group.admissionRevision ?? 0) + 1;
  const joinedAt = Date.now();
  const joinedAfterDepartureId = (
    await latestDepartureForPerson(ctx, groupId, personId)
  )?._id;
  const membershipId = await ctx.db.insert('groupMemberships', {
    groupId,
    personId,
    role: 'MEMBER',
    joinedAt,
    admissionRevision,
    joinedAfterDepartureId,
  });
  await ctx.db.patch(groupId, {
    memberCount: group.memberCount + 1,
    admissionRevision,
    updatedAt: Date.now(),
  });
  const guestRegistration = await ctx.db
    .query('memberships')
    .withIndex('by_person_and_groupGuestInviteId', q =>
      q.eq('personId', personId).gt('groupGuestInviteId', undefined)
    )
    .first();
  if (guestRegistration)
    await ctx.scheduler.runAfter(0, internal.groupEvents.admissionBridge.run, {
      groupId,
      personId,
      groupMembershipId: membershipId,
      admissionRevision,
      joinedAt,
      joinedAfterDepartureId,
    });
  return { membershipId, created: true };
}
