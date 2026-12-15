import { afterEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const config = { guildId: '123456', guildName: 'Community' };
const addon = { addonType: 'discord', config };

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'private-discord-owner');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Private plans',
  });
  await t.run(ctx =>
    ctx.db.insert('discordGuildAuthorizations', {
      ...config,
      personId: owner.personId,
      authorizedAt: Date.now(),
      botInstalled: true,
    })
  );
  const event = {
    title: 'Private meetup',
    category: 'GROUP' as const,
    groupId,
    chosenDateTime: new Date(Date.now() + 86400000).toISOString(),
  };
  return { t, owner, event };
}

it('rejects guild-wide publication even for a Group owner authorized to manage the guild', async () => {
  const { owner, event } = await fixture();
  await expect(
    owner.auth.mutation(api.events.mutations.createEvent, {
      ...event,
      addons: [addon],
    })
  ).rejects.toThrow(/Group Events/);
  const { eventId } = await owner.auth.mutation(
    api.events.mutations.createEvent,
    event
  );
  await expect(
    owner.auth.mutation(api.addons.mutations.enableAddon, {
      eventId,
      ...addon,
    })
  ).rejects.toThrow(/Group Events/);
  await expect(
    owner.auth.mutation(api.addons.mutations.replaceBuiltInAddonConfigs, {
      eventId,
      addons: [addon],
    })
  ).rejects.toThrow(/Group Events/);
});

it('skips queued Discord creations and updates for Group Events before contacting Discord', async () => {
  const { t, owner, event } = await fixture();
  const { eventId } = await owner.auth.mutation(
    api.events.mutations.createEvent,
    event
  );
  vi.stubEnv('DISCORD_BOT_TOKEN', 'test-only');
  const send = vi.fn(async () => Response.json({ id: '123' }));
  vi.stubGlobal('fetch', send);
  const args = { eventId, guildId: config.guildId };
  await t.action(internal.discord.actions.createDiscordEvent, args);
  await t.action(internal.discord.actions.updateDiscordEvent, {
    ...args,
    discordEventId: '123',
  });
  expect(send).not.toHaveBeenCalled();
});
