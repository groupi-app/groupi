import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { ObjectType } from 'convex/values';
import { requireDeliveryCapture } from './config';
import { deliveryMessage } from './contracts';

export function captures(ctx: QueryCtx, runId: string) {
  return ctx.db
    .query('testDeliveryCaptures')
    .withIndex('by_runId', q => q.eq('runId', runId));
}

export function retirement(ctx: QueryCtx, runId: string) {
  return ctx.db
    .query('testDeliveryRetirements')
    .withIndex('by_runId', q => q.eq('runId', runId))
    .unique();
}

export async function requireActiveDeliveryCapture(
  ctx: QueryCtx,
  runId: string
) {
  const config = requireDeliveryCapture(runId);
  if (await retirement(ctx, runId)) throw new Error('Delivery run has retired');
  return config;
}

export async function recordDelivery(
  ctx: MutationCtx,
  runId: string,
  message: ObjectType<typeof deliveryMessage>
) {
  await requireActiveDeliveryCapture(ctx, runId);
  await ctx.db.insert('testDeliveryCaptures', { ...message, runId });
  return !message.fail;
}
