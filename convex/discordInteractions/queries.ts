import { v } from 'convex/values';
import { internalQuery } from '../_generated/server';
import {
  discordEventCursor,
  discordEventPage,
  listDiscordEvents,
} from '../events/discord';
import { resolveDiscordPerson } from './identity';

export const list = internalQuery({
  args: {
    discordUserId: v.string(),
    cursor: v.optional(discordEventCursor),
    voting: v.optional(v.boolean()),
  },
  returns: v.union(v.null(), discordEventPage),
  handler: async (ctx, { discordUserId, cursor, voting }) => {
    const person = await resolveDiscordPerson(ctx, discordUserId);
    if (!person) return null;
    return listDiscordEvents(ctx, person._id, {
      mode: voting ? 'voting' : 'upcoming',
      limit: voting ? 25 : 6,
      cursor,
    });
  },
});

export const choices = internalQuery({
  args: {
    discordUserId: v.string(),
    search: v.string(),
    mode: v.union(v.literal('rsvp'), v.literal('invite')),
    cursor: v.optional(discordEventCursor),
  },
  returns: v.union(v.null(), discordEventPage),
  handler: async (ctx, { discordUserId, search, mode, cursor }) => {
    const person = await resolveDiscordPerson(ctx, discordUserId);
    return person
      ? listDiscordEvents(ctx, person._id, { search, mode, limit: 25, cursor })
      : null;
  },
});
