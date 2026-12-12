import { ConvexError, v } from 'convex/values';
import {
  internalMutation,
  type MutationCtx,
  type QueryCtx,
} from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import {
  groupEventAccessForPerson,
  hasCurrentGroupEventParticipation,
} from '../groupEvents/access';
import { requireNoEventExclusion } from '../groups/exclusions';
import { components } from '../_generated/api';
import type { Doc as AuthDoc } from '../betterAuth/_generated/dataModel';
import { livePerson } from '../groups/model';
import { isEventComplete } from '../events/lifecycle';
import { latestDepartureForPerson } from '../groupEvents/departures';
import {
  hasGuestRecipientRestriction,
  guestRecipientExclusionGeneration,
} from '../groupEvents/guestPolicy';
import {
  acceptGuestInvitationForPerson,
  guestAcceptanceResult,
} from '../groupEvents/guestAcceptance';
import { hash } from '../lib/requestId';
import { z } from '@hono/zod-openapi';
import {
  queueDisabledGuestRetirement,
  queueRevokedGuestRetirement,
} from '../groupEvents/guestRetirement';

export async function requireGuestManager(
  ctx: QueryCtx,
  eventId: Id<'events'>,
  personId: Id<'persons'>
) {
  const event = await ctx.db.get(eventId);
  if (!event || event.category !== 'GROUP' || !event.groupId)
    throw new ConvexError({
      code: 'NOT_FOUND',
      message: 'Group Event not found.',
    });
  const owningEvent = { ...event, groupId: event.groupId };
  const access = await groupEventAccessForPerson(ctx, event, personId);
  if (access?.isManager) return owningEvent;
  await requireNoEventExclusion(ctx, eventId, personId);
  const membership = await ctx.db
    .query('memberships')
    .withIndex('by_person_event', q =>
      q.eq('personId', personId).eq('eventId', eventId)
    )
    .unique();
  if (
    !membership ||
    membership.role !== 'ORGANIZER' ||
    !(await hasCurrentGroupEventParticipation(ctx, event, membership))
  )
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Current Group manager or named Organizer authority required.',
    });
  return owningEvent;
}

export async function setGuestPolicyForPerson(
  ctx: MutationCtx,
  {
    eventId,
    personId,
    enabled,
    confirmGuestRemoval,
  }: {
    eventId: Id<'events'>;
    personId: Id<'persons'>;
    enabled: boolean;
    confirmGuestRemoval?: boolean;
  }
): Promise<{ enabled: boolean; epoch: number }> {
  const event = await requireGuestManager(ctx, eventId, personId);
  const current = event.allowExternalGuests ?? false;
  const epoch = event.guestPolicyEpoch ?? 0;
  if (enabled === current) return { enabled, epoch };
  if (!enabled && !confirmGuestRemoval)
    throw new ConvexError({
      code: 'CONFIRMATION_REQUIRED',
      message:
        'Confirm ending access for outside guests before disabling guests.',
    });
  await ctx.db.patch(eventId, {
    allowExternalGuests: enabled,
    guestPolicyEpoch: epoch + 1,
    updatedAt: Date.now(),
  });
  if (!enabled) await queueDisabledGuestRetirement(ctx, event);
  return { enabled, epoch: epoch + 1 };
}

/** Internal policy boundary. No guest participation is granted by this operation. */
export const setPolicy = internalMutation({
  args: {
    eventId: v.id('events'),
    personId: v.id('persons'),
    enabled: v.boolean(),
    confirmGuestRemoval: v.optional(v.boolean()),
  },
  returns: v.object({ enabled: v.boolean(), epoch: v.number() }),
  handler: async (ctx, { eventId, personId, enabled, confirmGuestRemoval }) => {
    return setGuestPolicyForPerson(ctx, {
      eventId,
      personId,
      enabled,
      confirmGuestRemoval,
    });
  },
});

export async function issueGuestInvitationForPerson(
  ctx: MutationCtx,
  {
    eventId,
    personId,
    email,
    operationId,
    expiresAt,
  }: {
    eventId: Id<'events'>;
    personId: Id<'persons'>;
    email: string;
    operationId: string;
    expiresAt?: number;
  }
): Promise<{
  inviteId: Id<'groupEventGuestInvites'>;
  token: string;
  expiresAt: number | null;
}> {
  const event = await requireGuestManager(ctx, eventId, personId);
  const now = Date.now();
  if (!event.allowExternalGuests || isEventComplete(event, now))
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Guest invitations are unavailable for this Event.',
    });
  const normalizedEmail = email.trim().toLowerCase();
  if (
    !z.string().email().safeParse(normalizedEmail).success ||
    !operationId.trim() ||
    operationId.length > 200 ||
    (expiresAt !== undefined && !Number.isFinite(expiresAt))
  )
    throw new ConvexError({
      code: 'VALIDATION_ERROR',
      message: 'Invalid guest invitation.',
    });
  const payloadHash = await hash({
    email: normalizedEmail,
    expiresAt: expiresAt ?? null,
  });
  const previous = await ctx.db
    .query('groupEventGuestInvites')
    .withIndex('by_event_issuer_operation', q =>
      q
        .eq('eventId', eventId)
        .eq('issuerPersonId', personId)
        .eq('operationId', operationId)
    )
    .unique();
  const user = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
    model: 'user',
    where: [{ field: 'email', operator: 'eq', value: normalizedEmail }],
  })) as AuthDoc<'user'> | null;
  const recipient = previous?.recipientPersonId
    ? await ctx.db.get(previous.recipientPersonId)
    : user
      ? await ctx.db
          .query('persons')
          .withIndex('by_user_id', q => q.eq('userId', user._id))
          .unique()
      : null;
  const recipientId = previous?.recipientPersonId ?? recipient?._id;
  const exclusionGeneration = recipientId
    ? await guestRecipientExclusionGeneration(ctx, event.groupId, recipientId)
    : 0;
  if (
    recipientId &&
    (!(await livePerson(ctx, recipientId)) ||
      (await hasGuestRecipientRestriction(ctx, event, recipientId)))
  )
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Recipient is unavailable.',
    });
  if (previous) {
    if (previous.payloadHash !== payloadHash)
      throw new ConvexError({
        code: 'IDEMPOTENCY_CONFLICT',
        message: 'Operation identifier has different invitation input.',
      });
    if ((previous.invitationEpoch ?? 0) !== (event.guestInvitationEpoch ?? 0))
      throw new ConvexError({
        code: 'INVITE_UNAVAILABLE',
        message:
          'This invitation ended with the previous Event. Issue a fresh invitation.',
      });
    if ((previous.exclusionGeneration ?? 0) !== exclusionGeneration)
      throw new ConvexError({
        code: 'INVITE_UNAVAILABLE',
        message:
          'This invitation ended with a community exclusion. Issue a fresh invitation.',
      });
    return {
      inviteId: previous._id,
      token: previous.token,
      expiresAt: previous.expiresAt ?? null,
    };
  }
  if (expiresAt !== undefined && expiresAt <= now)
    throw new ConvexError({
      code: 'VALIDATION_ERROR',
      message: 'Guest invitation expiry must be in the future.',
    });
  const departure = recipient
    ? await latestDepartureForPerson(ctx, event.groupId, recipient._id)
    : null;
  const token = crypto.randomUUID();
  const inviteId = await ctx.db.insert('groupEventGuestInvites', {
    eventId,
    issuerPersonId: personId,
    operationId,
    payloadHash,
    token,
    policyEpoch: event.guestPolicyEpoch ?? 0,
    invitationEpoch: event.guestInvitationEpoch ?? 0,
    exclusionGeneration,
    recipientEmail: normalizedEmail,
    recipientPersonId: user?.emailVerified ? recipient?._id : undefined,
    departureId: departure?._id,
    expiresAt,
    createdAt: now,
    updatedAt: now,
  });
  return { inviteId, token, expiresAt: expiresAt ?? null };
}

/** Creates only an invitation record. Delivery and acceptance are separate actions. */
export const issue = internalMutation({
  args: {
    eventId: v.id('events'),
    personId: v.id('persons'),
    email: v.string(),
    operationId: v.string(),
    expiresAt: v.optional(v.number()),
  },
  returns: v.object({
    inviteId: v.id('groupEventGuestInvites'),
    token: v.string(),
    expiresAt: v.union(v.number(), v.null()),
  }),
  handler: async (
    ctx,
    { eventId, personId, email, operationId, expiresAt }
  ) => {
    return issueGuestInvitationForPerson(ctx, {
      eventId,
      personId,
      email,
      operationId,
      expiresAt,
    });
  },
});

export async function revokeGuestInvitationForPerson(
  ctx: MutationCtx,
  {
    eventId,
    personId,
    inviteId,
  }: {
    eventId: Id<'events'>;
    personId: Id<'persons'>;
    inviteId: Id<'groupEventGuestInvites'>;
  }
): Promise<{ revoked: true }> {
  const event = await requireGuestManager(ctx, eventId, personId);
  const invitation = await ctx.db.get(inviteId);
  if (!invitation || invitation.eventId !== eventId)
    throw new ConvexError({
      code: 'NOT_FOUND',
      message: 'Invitation not found.',
    });
  if (invitation.revokedAt === undefined) {
    await queueRevokedGuestRetirement(ctx, event, invitation);
    await ctx.db.patch(inviteId, {
      revokedAt: Date.now(),
      updatedAt: Date.now(),
    });
  }
  return { revoked: true as const };
}

export const revoke = internalMutation({
  args: {
    eventId: v.id('events'),
    personId: v.id('persons'),
    inviteId: v.id('groupEventGuestInvites'),
  },
  returns: v.object({ revoked: v.literal(true) }),
  handler: async (ctx, { eventId, personId, inviteId }) => {
    return revokeGuestInvitationForPerson(ctx, { eventId, personId, inviteId });
  },
});

/** Internal acceptance until the complete Group Event release gates are satisfied. */
export const accept = internalMutation({
  args: { personId: v.id('persons'), token: v.string() },
  returns: guestAcceptanceResult,
  handler: async (ctx, { personId, token }) =>
    acceptGuestInvitationForPerson(ctx, personId, token),
});
