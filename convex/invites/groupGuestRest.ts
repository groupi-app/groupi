import { setGuestPolicyForPerson } from './groupGuestInvitations';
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
