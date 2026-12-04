import {
  listGuestInvitationsForPerson,
  sendGuestInvitationForPerson,
  retryGuestInvitationForPerson,
  guestManagementListResult,
} from './groupGuestManagement';
import { requireLegacyCredential } from '../api/legacyCredential';
import {
  setGuestPolicyForPerson,
  revokeGuestInvitationForPerson,
} from './groupGuestInvitations';
import { ConvexError, v } from 'convex/values';
import { internalMutation, type MutationCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import { requireLegacyWriteCredential } from '../api/legacyCredential';
import {
  guestPreviewResult,
  verifyGuestPreviewForPerson,
} from '../groupEvents/guestPreview';
import {
  guestAcceptanceResult,
  acceptGuestInvitationForPerson,
} from '../groupEvents/guestAcceptance';

const actorToken = {
  personId: v.id('persons'),
  userId: v.string(),
  credentialId: v.string(),
  token: v.string(),
};

async function requireInvitationActor(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  userId: string,
  credentialId: string
) {
  const person = await ctx.db.get(personId);
  if (!person || person.userId !== userId)
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Credential identity does not match.',
    });
  await requireLegacyWriteCredential(ctx, personId, credentialId, 'invites');
}

export const verify = internalMutation({
  args: actorToken,
  returns: guestPreviewResult,
  handler: async (ctx, { personId, userId, credentialId, token }) => {
    await requireInvitationActor(ctx, personId, userId, credentialId);
    return verifyGuestPreviewForPerson(ctx, personId, token);
  },
});

export const accept = internalMutation({
  args: actorToken,
  returns: guestAcceptanceResult,
  handler: async (ctx, { personId, userId, credentialId, token }) => {
    await requireInvitationActor(ctx, personId, userId, credentialId);
    return acceptGuestInvitationForPerson(ctx, personId, token);
  },
});

export const setPolicy = internalMutation({
  args: {
    personId: v.id('persons'),
    userId: v.string(),
    credentialId: v.string(),
    eventId: v.id('events'),
    enabled: v.boolean(),
    confirmGuestRemoval: v.optional(v.boolean()),
  },
  returns: v.object({ enabled: v.boolean(), epoch: v.number() }),
  handler: async (ctx, { personId, userId, credentialId, ...policy }) => {
    const person = await ctx.db.get(personId);
    if (!person || person.userId !== userId)
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Credential identity does not match.',
      });
    await requireLegacyWriteCredential(ctx, personId, credentialId, 'events');
    return setGuestPolicyForPerson(ctx, { personId, ...policy });
  },
});

const managerActor = {
  personId: v.id('persons'),
  userId: v.string(),
  credentialId: v.string(),
  eventId: v.id('events'),
};
async function requireManagerActor(
  ctx: MutationCtx,
  args: { personId: Id<'persons'>; userId: string; credentialId: string },
  action: 'read' | 'write'
) {
  const person = await ctx.db.get(args.personId);
  if (!person || person.userId !== args.userId)
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Credential identity does not match.',
    });
  await requireLegacyCredential(
    ctx,
    args.personId,
    args.credentialId,
    'invites',
    action
  );
}
export const list = internalMutation({
  args: {
    ...managerActor,
    limit: v.number(),
    cursor: v.union(v.string(), v.null()),
  },
  returns: guestManagementListResult,
  handler: async (ctx, args) => {
    await requireManagerActor(ctx, args, 'read');
    return listGuestInvitationsForPerson(ctx, args.personId, args.eventId, {
      numItems: args.limit,
      cursor: args.cursor,
    });
  },
});
export const send = internalMutation({
  args: {
    ...managerActor,
    email: v.string(),
    operationId: v.string(),
    expiresAt: v.optional(v.number()),
  },
  returns: v.id('groupEventGuestInvites'),
  handler: async (ctx, args): Promise<Id<'groupEventGuestInvites'>> => {
    await requireManagerActor(ctx, args, 'write');
    return sendGuestInvitationForPerson(ctx, args.personId, {
      eventId: args.eventId,
      email: args.email,
      operationId: args.operationId,
      expiresAt: args.expiresAt,
    });
  },
});
export const retry = internalMutation({
  args: { ...managerActor, inviteId: v.id('groupEventGuestInvites') },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireManagerActor(ctx, args, 'write');
    return retryGuestInvitationForPerson(
      ctx,
      args.personId,
      args.eventId,
      args.inviteId
    );
  },
});
export const revoke = internalMutation({
  args: { ...managerActor, inviteId: v.id('groupEventGuestInvites') },
  returns: v.object({ revoked: v.literal(true) }),
  handler: async (ctx, args): Promise<{ revoked: true }> => {
    await requireManagerActor(ctx, args, 'write');
    return revokeGuestInvitationForPerson(ctx, {
      eventId: args.eventId,
      personId: args.personId,
      inviteId: args.inviteId,
    });
  },
});
