import { v } from 'convex/values';
import { internalQuery } from '../_generated/server';
import { discordEventSummary, listDiscordEvents } from '../events/discord';
import { resolveDiscordPerson } from './identity';

export const list = internalQuery({
  args: { discordUserId: v.string() },
  returns: v.union(v.null(), v.array(discordEventSummary)),
  handler: async (ctx, { discordUserId }) => {
    const person = await resolveDiscordPerson(ctx, discordUserId);
    return person ? listDiscordEvents(ctx, person._id) : null;
  },
});
