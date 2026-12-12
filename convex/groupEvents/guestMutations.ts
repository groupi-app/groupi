import { v } from 'convex/values';
import { mutation } from '../_generated/server';
import { getCurrentPerson, requireAuth } from '../auth';
import {
  guestPreviewResult,
  verifyGuestPreviewForPerson,
} from './guestPreview';
import {
  guestAcceptanceResult,
  acceptGuestInvitationForPerson,
} from './guestAcceptance';

export const verifyPreview = mutation({
  args: { token: v.string() },
  returns: guestPreviewResult,
  handler: async (ctx, { token }) => {
    const person = await getCurrentPerson(ctx);
    return person
      ? verifyGuestPreviewForPerson(ctx, person._id, token)
      : { state: 'UNAVAILABLE' as const };
  },
});

export const accept = mutation({
  args: { token: v.string() },
  returns: guestAcceptanceResult,
  handler: async (ctx, { token }) => {
    const { person } = await requireAuth(ctx);
    return acceptGuestInvitationForPerson(ctx, person._id, token);
  },
});
