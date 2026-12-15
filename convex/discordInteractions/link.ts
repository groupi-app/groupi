import { v } from 'convex/values';
import { query } from '../_generated/server';
import { requireAuth } from '../auth';
import {
  discordEventCursor,
  discordEventPage,
  listDiscordEvents,
} from '../events/discord';
import { resolveDiscordPerson } from './identity';
import { listLinkDiscordUser } from './linkState';

export const confirm = query({
  args: { state: v.string(), cursor: v.optional(discordEventCursor) },
  returns: v.union(
    v.object({ status: v.literal('expired') }),
    v.object({ status: v.literal('link_required') }),
    v.object({
      status: v.literal('confirmed'),
      ...discordEventPage.fields,
    })
  ),
  handler: async (ctx, { state, cursor }) => {
    const { person } = await requireAuth(ctx);
    const discordUserId = await listLinkDiscordUser(state);
    if (!discordUserId) return { status: 'expired' } as const;
    const linkedPerson = await resolveDiscordPerson(ctx, discordUserId);
    if (linkedPerson?._id !== person._id)
      return { status: 'link_required' } as const;
    return {
      status: 'confirmed',
      ...(await listDiscordEvents(ctx, person._id, { cursor, limit: 25 })),
    } as const;
  },
});
