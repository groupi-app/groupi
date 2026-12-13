import { internal } from '../_generated/api';
import { internalMutation } from '../_generated/server';
import { v } from 'convex/values';

const receiptLifetimeMs = 24 * 60 * 60 * 1000;
const batchSize = 100;

export const prune = internalMutation({
  args: {},
  returns: v.null(),
  handler: async ctx => {
    const expired = await ctx.db
      .query('discordInteractionReceipts')
      .withIndex('by_creation_time', q =>
        q.lt('_creationTime', Date.now() - receiptLifetimeMs)
      )
      .take(batchSize);
    await Promise.all(expired.map(receipt => ctx.db.delete(receipt._id)));
    if (expired.length === batchSize)
      await ctx.scheduler.runAfter(
        0,
        internal.discordInteractions.receipts.prune,
        {}
      );
    return null;
  },
});
