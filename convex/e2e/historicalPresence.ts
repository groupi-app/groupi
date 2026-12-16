import { v } from 'convex/values';
import { internalMutation } from '../_generated/server';
import { reviewedPresenceDigest } from './historicalPresenceEvidence';

/** One-time operator repair for historical records that predate fixture ownership ledgers. */
export const cleanupReviewedOrphan = internalMutation({
  args: {
    rowId: v.id('personPresence'),
    personId: v.id('persons'),
    apply: v.boolean(),
  },
  returns: v.union(
    v.literal('alreadyAbsent'),
    v.literal('profilePresent'),
    v.literal('attributable'),
    v.literal('removed')
  ),
  handler: async (ctx, { rowId, personId, apply }) => {
    if (
      process.env.CONVEX_CLOUD_URL !== 'https://zany-rooster-824.convex.cloud'
    ) {
      throw new Error(
        'Historical cleanup requires the reviewed staging deployment'
      );
    }

    const pair = new TextEncoder().encode(JSON.stringify([rowId, personId]));
    const hash = await crypto.subtle.digest('SHA-256', pair);
    const digest = Array.from(new Uint8Array(hash), byte =>
      byte.toString(16).padStart(2, '0')
    ).join('');
    if (digest !== reviewedPresenceDigest) {
      throw new Error('Presence records require reviewed fixture ownership');
    }

    const row = await ctx.db.get('personPresence', rowId);
    if (!row) return 'alreadyAbsent';
    if (row.personId !== personId)
      throw new Error('Reviewed presence ownership changed');
    if (await ctx.db.get('persons', personId)) return 'profilePresent';
    if (!apply) return 'attributable';

    await ctx.db.delete('personPresence', rowId);
    return 'removed';
  },
});
