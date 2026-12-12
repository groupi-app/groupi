import {
  groupEventAccessForPerson,
  hasCurrentGroupEventParticipation,
} from '../groupEvents/access';
import { isEventComplete } from './lifecycle';
import { nextParticipationRevision } from '../events/participationRevision';
import {
  requireNoEventExclusion,
  isEventExcludedForPerson,
} from '../groups/exclusions';
import { resolveAdmissionPolicy, eventAdmissionAccess } from './admission';
import { eventDiscoveryReasons } from '../groupEventAudiences/access';
import { requirePerson } from '../groups/model';
import type { QueryCtx, MutationCtx } from '../_generated/server';
import type { Id, Doc } from '../_generated/dataModel';
import { ConvexError } from 'convex/values';
import { requireWriteRole } from './writes';
import { notifyEventModerators, notifyPerson } from '../lib/notifications';
import { checkIsBlocked } from '../lib/privacy';
import { getOrComputeMemberCount } from '../lib/memberCount';
import { cascadeDeleteEventData } from '../lib/cascade';
import { dispatchAddonLifecycle } from '../addons/lifecycle';
import { bindGuestRecipientForPerson } from '../invites/groupGuestRecipients';
import { groupGuestRecipientCanParticipate } from '../groupEvents/guestAccess';
import { membershipFor } from '../groups/policy';
import { getEventMembershipForPerson } from '../auth';
export async function deleteEventForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  eventId: Id<'events'>
) {
  await requireWriteRole(ctx, eventId, personId, 'ORGANIZER');

  const event = await ctx.db.get(eventId);
  if (!event) {
    throw new ConvexError({ code: 'FORBIDDEN', message: 'Event not found' });
  }

  if (event.imageStorageId) {
    try {
      await ctx.storage.delete(event.imageStorageId);
    } catch {
      // Ignore errors - file may already be deleted
    }
  }

  await cascadeDeleteEventData(ctx, eventId);

  return { success: true };
}

export async function updateMemberRoleForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  membershipId: Id<'memberships'>,
  newRole: 'ORGANIZER' | 'MODERATOR' | 'ATTENDEE'
) {
  // Get the membership to update
  const membership = await ctx.db.get(membershipId);
  if (!membership) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Membership not found',
    });
  }

  // Require organizer or moderator role in this event (single auth call)
  const currentPerson = { _id: personId };
  await requireWriteRole(ctx, membership.eventId, personId, 'MODERATOR');

  const event = await ctx.db.get(membership.eventId);
  if (event?.category === 'GROUP') {
    if (membership.role === 'ORGANIZER' || newRole === 'ORGANIZER')
      throw new ConvexError({
        code: 'FORBIDDEN',
        message:
          'Use named Organizer offers or role resignation for Group Events.',
      });
    if (newRole === 'MODERATOR') {
      const groupAccess = await groupEventAccessForPerson(
        ctx,
        event,
        membership.personId
      );
      if (
        !groupAccess?.eligible ||
        !groupAccess.groupMembership ||
        !(await getEventMembershipForPerson(
          ctx,
          event._id,
          membership.personId
        ))
      )
        throw new ConvexError({
          code: 'FORBIDDEN',
          message:
            'Only a current Group participant can become an Event Moderator.',
        });
    }
  }

  if (membership.role === 'ORGANIZER' || newRole === 'ORGANIZER') {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Use an accepted ownership transfer to change the Organizer',
    });
  }

  // Update the role
  await ctx.db.patch(membershipId, {
    role: newRole,
    updatedAt: Date.now(),
  });

  // Get the updated membership
  const updatedMembership = await ctx.db.get(membershipId);

  // Notify the affected user about their role change
  const notificationType =
    newRole === 'MODERATOR' ? 'USER_PROMOTED' : 'USER_DEMOTED';

  await notifyPerson(ctx, {
    personId: membership.personId,
    type: notificationType,
    authorId: currentPerson._id,
    eventId: membership.eventId,
  });

  return { membership: updatedMembership };
}

export async function removeMemberForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  membershipId: Id<'memberships'>
) {
  // Get the membership to remove
  const membership = await ctx.db.get(membershipId);
  if (!membership) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Membership not found',
    });
  }

  // Require organizer or moderator role in this event (single auth call)
  const currentPerson = { _id: personId };
  const currentMembership = await requireWriteRole(
    ctx,
    membership.eventId,
    personId,
    'MODERATOR'
  );

  const ownedEvent = await ctx.db.get(membership.eventId);
  if (
    ownedEvent?.category === 'GROUP' &&
    (await groupEventAccessForPerson(ctx, ownedEvent, membership.personId))
      ?.isManager
  )
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Change the Group management role before removing this person.',
    });

  if (
    membership.role === 'ORGANIZER' &&
    currentMembership.role !== 'ORGANIZER'
  ) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Only organizers can remove another organizer',
    });
  }

  // Prevent removing the last organizer
  if (membership.role === 'ORGANIZER' && ownedEvent?.category !== 'GROUP') {
    const organizers = await ctx.db
      .query('memberships')
      .withIndex('by_event_role', q =>
        q.eq('eventId', membership.eventId).eq('role', 'ORGANIZER')
      )
      .collect();

    if (organizers.length <= 1) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Cannot remove the last organizer',
      });
    }
  }

  // Delete all availabilities for this membership
  const availabilities = await ctx.db
    .query('availabilities')
    .withIndex('by_membership', q => q.eq('membershipId', membershipId))
    .collect();

  for (const availability of availabilities) {
    await ctx.db.delete(availability._id);
  }

  // Notify the removed user (before deleting membership so we have eventId)
  await notifyPerson(ctx, {
    personId: membership.personId,
    type: 'USER_LEFT', // Using USER_LEFT as it indicates removal from event
    authorId: currentPerson._id,
    eventId: membership.eventId,
  });

  // Dispatch onMemberLeft lifecycle before deleting membership
  await dispatchAddonLifecycle(ctx, membership.eventId, 'onMemberLeft', {
    personId: membership.personId,
  });

  // Get count BEFORE deleting so fallback path counts correctly
  const event = await ctx.db.get(membership.eventId);
  const countBeforeDelete = event
    ? await getOrComputeMemberCount(ctx, membership.eventId, event)
    : 0;

  await ctx.db.delete(membershipId);

  if (event) {
    await ctx.db.patch(membership.eventId, {
      memberCount: Math.max(0, countBeforeDelete - 1),
    });
  }

  return { success: true };
}

export async function leaveEventForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  eventId: Id<'events'>
) {
  // Require authentication
  const person = { _id: personId };

  const membership = await ctx.db
    .query('memberships')
    .withIndex('by_person_event', q =>
      q.eq('personId', person._id).eq('eventId', eventId)
    )
    .first();

  if (!membership) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'You are not a member of this event',
    });
  }

  const ownedEvent = await ctx.db.get(eventId);

  // Prevent the last organizer from leaving
  if (membership.role === 'ORGANIZER' && ownedEvent?.category !== 'GROUP') {
    const organizers = await ctx.db
      .query('memberships')
      .withIndex('by_event_role', q =>
        q.eq('eventId', eventId).eq('role', 'ORGANIZER')
      )
      .collect();

    if (organizers.length <= 1) {
      throw new ConvexError({
        code: 'PROTECTED_ORGANIZER',
        message:
          'Cannot leave event as the last organizer. Transfer ownership first.',
      });
    }
  }

  // Delete all availabilities for this membership
  const availabilities = await ctx.db
    .query('availabilities')
    .withIndex('by_membership', q => q.eq('membershipId', membership._id))
    .collect();

  for (const availability of availabilities) {
    await ctx.db.delete(availability._id);
  }

  // Notify organizers/moderators about member leaving (before deleting)
  await notifyEventModerators(ctx, {
    eventId,
    type: 'USER_LEFT',
    authorId: person._id,
  });

  // Dispatch onMemberLeft lifecycle before deleting membership
  await dispatchAddonLifecycle(ctx, eventId, 'onMemberLeft', {
    personId: person._id,
  });

  const eventDoc = await ctx.db.get(eventId);
  const countBeforeDelete = eventDoc
    ? await getOrComputeMemberCount(ctx, eventId, eventDoc)
    : 0;

  await ctx.db.delete(membership._id);

  if (eventDoc) {
    await ctx.db.patch(eventId, {
      memberCount: Math.max(0, countBeforeDelete - 1),
    });
  }

  return { success: true };
}

export async function joinDiscoverableEventForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  eventId: Id<'events'>
) {
  await requirePerson(ctx, personId);
  const person = { _id: personId };

  // Revalidate admission and current audiences
  const event = await ctx.db.get(eventId);
  if (!event) {
    throw new ConvexError({ code: 'FORBIDDEN', message: 'Event not found' });
  }

  if (event.category === 'GROUP') {
    const access = await groupEventAccessForPerson(ctx, event, personId);
    if (
      !access?.eligible ||
      !access.groupMembership ||
      isEventComplete(event, Date.now())
    )
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Current Group eligibility is required to join this Event.',
      });
    const existing = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', personId).eq('eventId', eventId)
      )
      .unique();
    if (existing) {
      if (!(await hasCurrentGroupEventParticipation(ctx, event, existing)))
        throw new ConvexError({
          code: 'CONFLICT',
          message:
            'Previous Event participation cleanup must finish before joining again.',
        });
      return {
        membershipId: existing._id,
        success: true,
        role: existing.role,
        rsvpStatus: existing.rsvpStatus,
      };
    }
    const result = await admitAttendeeForPerson(
      ctx,
      personId,
      eventId,
      access.groupMembership._id
    );
    return {
      ...result,
      role: 'ATTENDEE' as const,
      rsvpStatus: 'PENDING' as const,
    };
  }

  if (resolveAdmissionPolicy(event) !== 'DIRECT') {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message:
        'This event is not open for discovery: an invitation is required',
    });
  }
  if (await checkIsBlocked(ctx, personId, event.creatorId))
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'This event is not available to join',
    });
  if (!(await eventAdmissionAccess(ctx, event, personId)).canJoin) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'This event is not available to join',
    });
  }

  // Verify the user is not already a member
  const existingMembership = await ctx.db
    .query('memberships')
    .withIndex('by_person_event', q =>
      q.eq('personId', person._id).eq('eventId', eventId)
    )
    .first();

  if (existingMembership) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'You are already a member of this event',
    });
  }

  // Verify the user is not banned
  const ban = await ctx.db
    .query('eventBans')
    .withIndex('by_person_event', q =>
      q.eq('personId', person._id).eq('eventId', eventId)
    )
    .first();

  if (ban) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'You are banned from this event',
    });
  }

  const result = await admitAttendeeForPerson(ctx, personId, eventId);
  return {
    ...result,
    role: 'ATTENDEE' as const,
    rsvpStatus: 'PENDING' as const,
  };
}

export async function updateEventPermissionsForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  {
    eventId,
    createPosts,
    inviteMembers,
    viewAttendeeList,
  }: {
    eventId: Id<'events'>;
    createPosts?: 'EVERYONE' | 'MODERATOR' | 'ORGANIZER';
    inviteMembers?: 'EVERYONE' | 'MODERATOR' | 'ORGANIZER';
    viewAttendeeList?: 'EVERYONE' | 'MODERATOR' | 'ORGANIZER';
  }
) {
  await requireWriteRole(ctx, eventId, personId, 'ORGANIZER');

  const event = await ctx.db.get(eventId);
  if (!event) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Event not found' });
  }

  const currentPermissions = event.permissions ?? {};
  const updatedPermissions = {
    ...currentPermissions,
    ...(createPosts !== undefined && { createPosts }),
    ...(inviteMembers !== undefined && { inviteMembers }),
    ...(viewAttendeeList !== undefined && { viewAttendeeList }),
  };

  await ctx.db.patch(eventId, {
    permissions: updatedPermissions,
    updatedAt: Date.now(),
  });
}

export async function canDiscoverEventForPerson(
  ctx: QueryCtx | MutationCtx,
  personId: Id<'persons'>,
  event: Doc<'events'>,
  now: number
) {
  if (await isEventExcludedForPerson(ctx, event._id, personId, now))
    return false;
  if (event.chosenDateTime !== undefined && event.chosenDateTime < now)
    return false;
  if (await checkIsBlocked(ctx, personId, event.creatorId)) return false;
  const reasons = await eventDiscoveryReasons(ctx, event, personId);
  if (!reasons.friends && reasons.groups.length === 0) return false;
  const [membership, ban] = await Promise.all([
    ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', personId).eq('eventId', event._id)
      )
      .first(),
    ctx.db
      .query('eventBans')
      .withIndex('by_person_event', q =>
        q.eq('personId', personId).eq('eventId', event._id)
      )
      .first(),
  ]);
  return membership === null && ban === null;
}

/** The one ordinary admission writer: existing membership never repeats side effects. */
export async function admitAttendeeForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  eventId: Id<'events'>,
  groupMembershipId?: Id<'groupMemberships'>,
  groupGuestInviteId?: Id<'groupEventGuestInvites'>
) {
  if (!groupGuestInviteId)
    await requireNoEventExclusion(ctx, eventId, personId);
  const event = await ctx.db.get(eventId);
  if (!event) throw new Error('Event not found');
  const existing = await ctx.db
    .query('memberships')
    .withIndex('by_person_event', q =>
      q.eq('personId', personId).eq('eventId', eventId)
    )
    .first();
  let admissionGroupMembershipId = groupMembershipId;
  if (groupGuestInviteId) {
    const invitation = await ctx.db.get(groupGuestInviteId);
    if (!invitation || invitation.eventId !== eventId)
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Invitation is unavailable.',
      });
    if (invitation.acceptedAt !== undefined) {
      if (
        !existing ||
        existing._id !== invitation.acceptedMembershipId ||
        invitation.recipientPersonId !== personId ||
        !(await hasCurrentGroupEventParticipation(ctx, event, existing))
      )
        throw new ConvexError({
          code: 'INVITE_UNAVAILABLE',
          message: 'This accepted invitation no longer grants participation.',
        });
      return { membershipId: existing._id, success: true };
    }
    const actor = await requirePerson(ctx, personId);
    if (
      !actor.user.emailVerified ||
      !(await bindGuestRecipientForPerson(ctx, personId, invitation.token))
        .bound ||
      !(await groupGuestRecipientCanParticipate(ctx, event, personId))
    )
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Invitation is unavailable.',
      });
    if (
      existing &&
      !(await hasCurrentGroupEventParticipation(ctx, event, existing))
    )
      throw new ConvexError({
        code: 'CONFLICT',
        message:
          'Previous Event participation cleanup must finish before joining again.',
      });
    if (event.groupId)
      admissionGroupMembershipId = (
        await membershipFor(ctx, event.groupId, personId)
      )?._id;
  }
  if (existing) {
    if (groupGuestInviteId)
      await ctx.db.patch(groupGuestInviteId, {
        acceptedAt: Date.now(),
        acceptedMembershipId: existing._id,
        updatedAt: Date.now(),
      });
    return { membershipId: existing._id, success: true };
  }
  const countBeforeInsert = await getOrComputeMemberCount(ctx, eventId, event);

  const now = Date.now();
  const membershipId = await ctx.db.insert('memberships', {
    participationRevision: await nextParticipationRevision(
      ctx,
      eventId,
      personId
    ),
    ...(admissionGroupMembershipId
      ? { groupMembershipId: admissionGroupMembershipId }
      : {}),
    ...(groupGuestInviteId ? { groupGuestInviteId } : {}),
    personId: personId,
    eventId: eventId,
    role: 'ATTENDEE',
    rsvpStatus: 'PENDING',
    updatedAt: now,
  });
  if (groupGuestInviteId)
    await ctx.db.patch(groupGuestInviteId, {
      acceptedAt: now,
      acceptedMembershipId: membershipId,
      updatedAt: now,
    });
  await ctx.db.patch(eventId, {
    memberCount: countBeforeInsert + 1,
  });

  // Notify organizers/moderators about the new member
  await notifyEventModerators(ctx, {
    eventId,
    type: 'USER_JOINED',
    authorId: personId,
  });

  // Dispatch onMemberJoined lifecycle
  await dispatchAddonLifecycle(ctx, eventId, 'onMemberJoined', {
    personId: personId,
  });

  return {
    membershipId,
    success: true,
    role: 'ATTENDEE' as const,
    rsvpStatus: 'PENDING' as const,
  };
}
