import { makeFunctionReference } from 'convex/server';
import type { ObjectType } from 'convex/values';
import type { ActionCtx } from '../_generated/server';
import { deliveryCaptureConfig } from './config';
import type { deliveryMessage } from './contracts';

type Message = ObjectType<typeof deliveryMessage>;

const record = makeFunctionReference<
  'mutation',
  Message & { runId: string },
  boolean
>('deliveryCapture/mutations:record');

/** Null selects normal delivery. A broken or expired capture deployment throws. */
export async function captureDelivery(
  ctx: Pick<ActionCtx, 'runMutation'> | { runQuery: ActionCtx['runQuery'] },
  message: Message
): Promise<boolean | null> {
  const config = deliveryCaptureConfig();
  if (!config) return null;
  if (!('runMutation' in ctx))
    throw new Error('Delivery capture requires a write context');
  return ctx.runMutation(record, { ...message, runId: config.runId });
}
