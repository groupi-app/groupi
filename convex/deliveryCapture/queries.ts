import {
  paginationOptsValidator,
  paginationResultValidator,
} from 'convex/server';
import { v } from 'convex/values';
import { internalQuery } from '../_generated/server';
import { deliveryChannel, deliveryMessage } from './contracts';
import { captures, requireActiveDeliveryCapture } from './model';

export const proof = internalQuery({
  args: { runId: v.string() },
  returns: v.object({
    runId: v.string(),
    expiresAt: v.number(),
    channels: v.array(deliveryChannel),
  }),
  handler: (ctx, { runId }) => requireActiveDeliveryCapture(ctx, runId),
});

// Private assertions only. Recipient and body must never enter published diagnostics.
export const list = internalQuery({
  args: { runId: v.string(), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({
      _id: v.id('testDeliveryCaptures'),
      _creationTime: v.number(),
      runId: v.string(),
      ...deliveryMessage,
    })
  ),
  handler: async (ctx, { runId, paginationOpts }) => {
    await requireActiveDeliveryCapture(ctx, runId);
    return captures(ctx, runId).paginate(paginationOpts);
  },
});
