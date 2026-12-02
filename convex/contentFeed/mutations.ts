import { ConvexError, v } from 'convex/values';
import { mutation } from '../_generated/server';
import { requireAuth } from '../auth';
import {
  contentContext,
  requireContentInteraction,
  requireContentManager,
} from '../groupTools/context';
import { pinnedPosts, setPinnedForPerson } from '../posts/controls';
import { feedItemRef } from './contracts';
import { nextPinTime, pinnedTools, toolPin } from './toolPins';

export const setPinned = mutation({
  args: {
    item: feedItemRef,
    pinned: v.boolean(),
    expectedRevision: v.number(),
  },
  returns: v.object({
    revision: v.number(),
    pinned: v.boolean(),
    pinnedAt: v.optional(v.number()),
  }),
  handler: async (ctx, { item, pinned, expectedRevision }) => {
    const { person } = await requireAuth(ctx);
    if (item.kind === 'POST')
      return setPinnedForPerson(ctx, person._id, {
        postId: item.id,
        pinned,
        expectedRevision,
      });

    const tool = await ctx.db.get(item.id);
    if (!tool || tool.kind !== item.kind)
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Content not found.',
      });
    const owner = contentContext(tool);
    await requireContentManager(ctx, person._id, owner);
    if (owner.eventId && !(await ctx.db.get(owner.eventId)))
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Event not found.' });
    if (pinned)
      await requireContentInteraction(ctx, person._id, owner, tool.kind);

    const pin = await toolPin(ctx, tool._id);
    const revision = pin?.pinRevision ?? 0;
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
      throw new ConvexError({
        code: 'VALIDATION_ERROR',
        message: 'A valid pin revision is required.',
      });
    if (revision !== expectedRevision)
      throw new ConvexError({
        code: 'STALE_REVISION',
        message: 'This pin changed. Refresh before trying again.',
      });
    if ((pin?.pinnedAt !== undefined) === pinned)
      return { revision, pinned, pinnedAt: pin?.pinnedAt };

    const pinnedAt = pinned
      ? nextPinTime([
          ...(await pinnedPosts(ctx, owner)),
          ...(await pinnedTools(ctx, owner)),
        ])
      : undefined;
    const next = revision + 1;
    if (pin) await ctx.db.patch(pin._id, { pinnedAt, pinRevision: next });
    else
      await ctx.db.insert('contentFeedToolPins', {
        ...owner,
        toolId: tool._id,
        pinnedAt,
        pinRevision: next,
      });
    return { revision: next, pinned, pinnedAt };
  },
});
