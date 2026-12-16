import { v } from 'convex/values';
import { internalMutation } from '../_generated/server';
import { configuredDeliveryRun } from './config';
import { deliveryMessage } from './contracts';
import { captures, recordDelivery, retirement } from './model';

export const record = internalMutation({
  args: { runId: v.string(), ...deliveryMessage },
  returns: v.boolean(),
  handler: (ctx, { runId, ...message }) => recordDelivery(ctx, runId, message),
});

export const retire = internalMutation({
  args: { runId: v.string() },
  returns: v.object({ removed: v.number(), complete: v.boolean() }),
  handler: async (ctx, { runId }) => {
    configuredDeliveryRun(runId);
    if (!(await retirement(ctx, runId))) {
      await ctx.db.insert('testDeliveryRetirements', { runId });
    }
    const rows = await captures(ctx, runId).take(51);
    await Promise.all(
      rows
        .slice(0, 50)
        .map(row => ctx.db.delete('testDeliveryCaptures', row._id))
    );
    return { removed: Math.min(rows.length, 50), complete: rows.length <= 50 };
  },
});
