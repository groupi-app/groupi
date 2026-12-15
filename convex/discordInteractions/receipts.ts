import { internal } from '../_generated/api';
import { internalMutation } from '../_generated/server';
import { v } from 'convex/values';

const receiptLifetimeMs = 24 * 60 * 60 * 1000;
const batchSize = 100;

export const discordJob = {
  interactionId: v.string(),
  payload: v.string(),
  issuedAt: v.number(),
  updateMessage: v.boolean(),
};

export const enqueue = internalMutation({
  args: discordJob,
  returns: v.null(),
  handler: async (ctx, job) => {
    const existing = await ctx.db
      .query('discordInteractionJobs')
      .withIndex('by_interaction_id', q =>
        q.eq('interactionId', job.interactionId)
      )
      .unique();
    if (existing) return null;
    await ctx.db.insert('discordInteractionJobs', {
      interactionId: job.interactionId,
    });
    await ctx.scheduler.runAfter(
      500,
      internal.discordInteractions.http.deliverResponse,
      {
        ...job,
        attempt: 0,
      }
    );
    return null;
  },
});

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
    const expiredJobs = await ctx.db
      .query('discordInteractionJobs')
      .withIndex('by_creation_time', q =>
        q.lt('_creationTime', Date.now() - receiptLifetimeMs)
      )
      .take(batchSize);
    await Promise.all(expiredJobs.map(job => ctx.db.delete(job._id)));
    if (expired.length === batchSize || expiredJobs.length === batchSize)
      await ctx.scheduler.runAfter(
        0,
        internal.discordInteractions.receipts.prune,
        {}
      );
    return null;
  },
});
