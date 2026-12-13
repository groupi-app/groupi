import { v } from 'convex/values';
import { internalQuery } from '../_generated/server';
import { discordEventSummary, listDiscordEvents } from '../events/discord';
import { resolveDiscordPerson } from './identity';
import { isEventExcludedForPerson } from '../groups/exclusions';
import { canInviteMembers } from '../invites/permissions';

export const list = internalQuery({
  args: { discordUserId: v.string() },
  returns: v.union(v.null(), v.array(discordEventSummary)),
  handler: async (ctx, { discordUserId }) => {
    const person = await resolveDiscordPerson(ctx, discordUserId);
    return person ? listDiscordEvents(ctx, person._id) : null;
  },
});

export const inviteChoices = internalQuery({
  args: { discordUserId: v.string(), search: v.string() },
  returns: v.array(v.object({ name: v.string(), value: v.id('events') })),
  handler: async (ctx, { discordUserId, search }) => {
    const person = await resolveDiscordPerson(ctx, discordUserId);
    if (!person) return [];
    const needle = search.trim().toLowerCase();
    const memberships = await ctx.db
      .query('memberships')
      .withIndex('by_person', q => q.eq('personId', person._id))
      .collect();
    const choices = await Promise.all(
      memberships.map(async ({ eventId, role }) => {
        const event = await ctx.db.get(eventId);
        const name =
          event?.title.replace(/\s+/g, ' ').trim() || 'Untitled event';
        if (
          !event ||
          !name.toLowerCase().includes(needle) ||
          !canInviteMembers(event, role) ||
          (await isEventExcludedForPerson(ctx, eventId, person._id))
        )
          return null;
        return { name, value: eventId };
      })
    );
    return choices
      .filter(choice => choice !== null)
      .sort((first, second) => first.name.localeCompare(second.name))
      .slice(0, 25)
      .map(choice => ({
        ...choice,
        name: Array.from(choice.name).slice(0, 100).join(''),
      }));
  },
});
