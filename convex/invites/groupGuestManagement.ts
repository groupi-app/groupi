import { ConvexError, v } from 'convex/values';
import { paginationOptsValidator } from 'convex/server';
import { internal } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from '../_generated/server';
import { requireAuth } from '../auth';
import { isEventComplete } from '../events/lifecycle';
import {
  requireGuestManager,
  issueGuestInvitationForPerson,
} from './groupGuestInvitations';
import { bindGuestRecipientForPerson } from './groupGuestRecipients';

const fiveMinutes = 5 * 60 * 1000;
const safeRetryWindow = 23 * 60 * 60 * 1000;

async function canSend(
  ctx: MutationCtx,
  event: Doc<'events'>,
  invite: Doc<'groupEventGuestInvites'>,
  now: number
) {
  if (
    !event.groupId ||
    !(await ctx.db.get(event.groupId)) ||
    !event.allowExternalGuests ||
    isEventComplete(event, now) ||
    invite.policyEpoch !== (event.guestPolicyEpoch ?? 0) ||
    (invite.invitationEpoch ?? 0) !== (event.guestInvitationEpoch ?? 0) ||
    invite.revokedAt !== undefined ||
    invite.acceptedAt !== undefined ||
    (invite.expiresAt !== undefined && invite.expiresAt <= now)
  )
    return false;
  if (!invite.recipientPersonId) return true;
  return (
    await bindGuestRecipientForPerson(
      ctx,
      invite.recipientPersonId,
      invite.token
    )
  ).bound;
}

export const guestManagementListResult = v.object({
  enabled: v.boolean(),
  canInvite: v.boolean(),
  page: v.array(
    v.object({
      inviteId: v.id('groupEventGuestInvites'),
      email: v.string(),
      status: v.string(),
      delivery: v.union(v.string(), v.null()),
    })
  ),
  isDone: v.boolean(),
  continueCursor: v.string(),
});

export async function listGuestInvitationsForPerson(
  ctx: QueryCtx | MutationCtx,
  personId: Id<'persons'>,
  eventId: Id<'events'>,
  paginationOpts: { numItems: number; cursor: string | null }
) {
  const event = await requireGuestManager(ctx, eventId, personId);
  const now = Date.now();
  const result = await ctx.db
    .query('groupEventGuestInvites')
    .withIndex('by_event', q => q.eq('eventId', eventId))
    .order('desc')
    .paginate({
      ...paginationOpts,
      numItems: Math.min(paginationOpts.numItems, 50),
    });
  const enabled = event.allowExternalGuests ?? false;
  const canInvite = enabled && !isEventComplete(event, now);
  return {
    enabled,
    canInvite,
    isDone: result.isDone,
    continueCursor: result.continueCursor,
    page: result.page.map(invite => {
      let status = 'PENDING';
      if (invite.revokedAt !== undefined) status = 'REVOKED';
      else if (invite.acceptedAt !== undefined) status = 'ACCEPTED';
      else if (
        !canInvite ||
        invite.policyEpoch !== (event.guestPolicyEpoch ?? 0) ||
        (invite.invitationEpoch ?? 0) !== (event.guestInvitationEpoch ?? 0) ||
        (invite.expiresAt !== undefined && invite.expiresAt <= now)
      )
        status = 'UNAVAILABLE';
      return {
        inviteId: invite._id,
        email: invite.recipientEmail,
        status,
        delivery: invite.delivery?.state ?? null,
      };
    }),
  };
}

export const list = query({
  args: {
    eventId: v.id('events'),
    paginationOpts: paginationOptsValidator,
  },
  returns: guestManagementListResult,
  handler: async (ctx, { eventId, paginationOpts }) => {
    const { person } = await requireAuth(ctx);
    return listGuestInvitationsForPerson(
      ctx,
      person._id,
      eventId,
      paginationOpts
    );
  },
});

export const setPolicy = mutation({
  args: {
    eventId: v.id('events'),
    enabled: v.boolean(),
    confirmGuestRemoval: v.optional(v.boolean()),
  },
  returns: v.object({ enabled: v.boolean(), epoch: v.number() }),
  handler: async (ctx, args): Promise<{ enabled: boolean; epoch: number }> => {
    const { person } = await requireAuth(ctx);
    return ctx.runMutation(internal.invites.groupGuestInvitations.setPolicy, {
      ...args,
      personId: person._id,
    });
  },
});

export const revoke = mutation({
  args: {
    eventId: v.id('events'),
    inviteId: v.id('groupEventGuestInvites'),
  },
  returns: v.object({ revoked: v.literal(true) }),
  handler: async (ctx, args): Promise<{ revoked: true }> => {
    const { person } = await requireAuth(ctx);
    return ctx.runMutation(internal.invites.groupGuestInvitations.revoke, {
      ...args,
      personId: person._id,
    });
  },
});

export async function sendGuestInvitationForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  args: {
    eventId: Id<'events'>;
    email: string;
    operationId: string;
    expiresAt?: number;
  }
): Promise<Id<'groupEventGuestInvites'>> {
  const { inviteId } = await issueGuestInvitationForPerson(ctx, {
    ...args,
    personId,
  });
  const invite = await ctx.db.get(inviteId);
  const event = await ctx.db.get(args.eventId);
  if (!invite || !event || !(await canSend(ctx, event, invite, Date.now())))
    throw new ConvexError({
      code: 'INVITE_UNAVAILABLE',
      message:
        'This invitation is no longer available. Create a new invitation.',
    });
  if (!invite.delivery) await queue(ctx, invite);
  return inviteId;
}

export const send = mutation({
  args: {
    eventId: v.id('events'),
    email: v.string(),
    operationId: v.string(),
    expiresAt: v.optional(v.number()),
  },
  returns: v.id('groupEventGuestInvites'),
  handler: async (ctx, args): Promise<Id<'groupEventGuestInvites'>> => {
    const { person } = await requireAuth(ctx);
    return sendGuestInvitationForPerson(ctx, person._id, args);
  },
});

async function queue(ctx: MutationCtx, invite: Doc<'groupEventGuestInvites'>) {
  const now = Date.now();
  await ctx.db.patch(invite._id, {
    delivery: {
      state: 'QUEUED',
      firstQueuedAt: invite.delivery?.firstQueuedAt ?? now,
      updatedAt: now,
      attempt: invite.delivery?.attempt ?? 0,
    },
  });
  await ctx.scheduler.runAfter(
    0,
    internal.invites.actions.sendGroupGuestInvite,
    {
      inviteId: invite._id,
    }
  );
}

export async function retryGuestInvitationForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  eventId: Id<'events'>,
  inviteId: Id<'groupEventGuestInvites'>
): Promise<null> {
  const event = await requireGuestManager(ctx, eventId, personId);
  const invite = await ctx.db.get(inviteId);
  const now = Date.now();
  if (
    !invite ||
    invite.eventId !== eventId ||
    !(await canSend(ctx, event, invite, now))
  )
    throw new ConvexError({
      code: 'INVITE_UNAVAILABLE',
      message: 'This invitation is no longer available.',
    });
  const delivery = invite.delivery;
  if (!delivery || delivery.state === 'SENT' || delivery.state === 'QUEUED')
    return null;
  if (delivery.state === 'SENDING' && now - delivery.updatedAt < fiveMinutes)
    throw new ConvexError({
      code: 'CONFLICT',
      message: 'Delivery is still in progress. Try again in a few minutes.',
    });
  if (now - delivery.firstQueuedAt >= safeRetryWindow)
    throw new ConvexError({
      code: 'CONFLICT',
      message:
        'The delivery retry window ended. Check provider delivery before sending another invitation.',
    });
  await queue(ctx, invite);
  return null;
}

export const retry = mutation({
  args: {
    eventId: v.id('events'),
    inviteId: v.id('groupEventGuestInvites'),
  },
  returns: v.null(),
  handler: async (ctx, { eventId, inviteId }) => {
    const { person } = await requireAuth(ctx);
    return retryGuestInvitationForPerson(ctx, person._id, eventId, inviteId);
  },
});

export const claimDelivery = internalMutation({
  args: { inviteId: v.id('groupEventGuestInvites') },
  returns: v.union(
    v.null(),
    v.object({ email: v.string(), token: v.string(), attempt: v.number() })
  ),
  handler: async (ctx, { inviteId }) => {
    const invite = await ctx.db.get(inviteId);
    const delivery = invite?.delivery;
    if (!invite || delivery?.state !== 'QUEUED') return null;
    const event = await ctx.db.get(invite.eventId);
    const now = Date.now();
    if (
      !event ||
      now - delivery.firstQueuedAt >= safeRetryWindow ||
      !(await canSend(ctx, event, invite, now))
    ) {
      await ctx.db.patch(inviteId, {
        delivery: { ...delivery, state: 'SUPPRESSED', updatedAt: now },
      });
      return null;
    }
    const attempt = delivery.attempt + 1;
    await ctx.db.patch(inviteId, {
      delivery: { ...delivery, state: 'SENDING', updatedAt: now, attempt },
    });
    return { email: invite.recipientEmail, token: invite.token, attempt };
  },
});

export const finishDelivery = internalMutation({
  args: {
    inviteId: v.id('groupEventGuestInvites'),
    attempt: v.number(),
    delivered: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, { inviteId, attempt, delivered }) => {
    const invite = await ctx.db.get(inviteId);
    const delivery = invite?.delivery;
    if (delivery?.state === 'SENDING' && delivery.attempt === attempt)
      await ctx.db.patch(inviteId, {
        delivery: {
          ...delivery,
          state: delivered ? 'SENT' : 'FAILED',
          updatedAt: Date.now(),
        },
      });
    return null;
  },
});
