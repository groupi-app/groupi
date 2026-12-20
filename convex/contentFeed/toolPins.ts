import { ConvexError } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { ContentContext } from '../groupTools/context';

type ReadCtx = MutationCtx | QueryCtx;
export const FEED_PIN_LIMIT = 3;

export function toolPin(ctx: ReadCtx, toolId: Id<'groupTools'>) {
  return ctx.db
    .query('contentFeedToolPins')
    .withIndex('by_toolId', q => q.eq('toolId', toolId))
    .unique();
}

export function pinnedTools(ctx: ReadCtx, owner: ContentContext) {
  const pins = ctx.db.query('contentFeedToolPins');
  return owner.eventId
    ? pins
        .withIndex('by_eventId_and_pinnedAt', q =>
          q.eq('eventId', owner.eventId).gt('pinnedAt', 0)
        )
        .order('desc')
        .take(FEED_PIN_LIMIT)
    : pins
        .withIndex('by_groupId_and_pinnedAt', q =>
          q.eq('groupId', owner.groupId).gt('pinnedAt', 0)
        )
        .order('desc')
        .take(FEED_PIN_LIMIT);
}

export function nextPinTime(current: { pinnedAt?: number }[]) {
  if (current.length >= FEED_PIN_LIMIT)
    throw new ConvexError({
      code: 'PIN_LIMIT',
      message:
        'Three items are already pinned. Unpin one before pinning another.',
    });
  return Math.max(Date.now(), ...current.map(row => (row.pinnedAt ?? 0) + 1));
}

export async function removeToolPin(
  ctx: MutationCtx,
  toolId: Id<'groupTools'>
) {
  const pin = await toolPin(ctx, toolId);
  if (pin) await ctx.db.delete(pin._id);
}

export async function clearPinsForDisabledKind(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  kind: Doc<'groupTools'>['kind']
) {
  const pins = await pinnedTools(ctx, { groupId });
  await Promise.all(
    pins.map(async pin => {
      const tool = await ctx.db.get(pin.toolId);
      if (tool?.kind === kind)
        await ctx.db.patch(pin._id, {
          pinnedAt: undefined,
          pinRevision: pin.pinRevision + 1,
        });
    })
  );
}
