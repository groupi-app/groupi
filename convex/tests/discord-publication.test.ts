import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../_generated/api';
import { setupDiscordAcceptance } from './discord-acceptance.helpers';

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function setup() {
  vi.useFakeTimers();
  const f = await setupDiscordAcceptance('role');
  const { eventId } = f.event;
  const addon = { eventId, addonType: 'discord' };
  const config = { guildId: '100', guildName: 'Shared guild' };
  const { auth } = f.owner;
  await auth.action(api.discord.actions.getAvailableGuilds, {});
  await auth.mutation(api.events.mutations.updateEvent, {
    eventId,
    location: 'Private address',
    description: 'Door code',
  });
  const chooseDate = () =>
    auth.mutation(api.events.mutations.chooseEventDate, {
      eventId,
      chosenDateTime: Date.now() + 86400000,
      selectionSource: 'MANUAL',
    });
  const drain = () => f.t.finishAllScheduledFunctions(vi.runAllTimers);
  const info = () =>
    auth.query(api.discord.queries.getDiscordEventInfo, { eventId });
  return { ...f, auth, eventId, addon, config, chooseDate, drain, info };
}

it('times out stalled announcement bodies and releases settled request timers', async () => {
  const f = await setup();
  await f.chooseDate();
  const deadlines: boolean[] = [];
  const settled: AbortSignal[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (
      init.method === 'POST' &&
      url.endsWith('/scheduled-events') &&
      !deadlines.length
    ) {
      const response = Response.json({});
      vi.spyOn(response, 'json').mockImplementation(async () => {
        vi.advanceTimersByTime(14999);
        deadlines.push(Boolean(init.signal?.aborted));
        vi.advanceTimersByTime(1);
        deadlines.push(Boolean(init.signal?.aborted));
        throw new Error('Body interrupted');
      });
      return response;
    }
    if (init.signal) settled.push(init.signal);
    if (url.endsWith('/scheduled-events') && init.method === 'GET')
      return Response.json([]);
    return f.provider(url, init);
  });
  await f.auth.mutation(api.addons.mutations.enableAddon, {
    ...f.addon,
    config: f.config,
  });
  await f.drain();
  expect(deadlines).toEqual([false, true]);
  expect(settled).toHaveLength(6); // Three lookups, each checking bot and guild.
  vi.advanceTimersByTime(15000);
  expect(settled.every(signal => !signal.aborted)).toBe(true);
  expect(await f.info()).toMatchObject({ status: 'failed' });
  const { notifications } = await f.auth.query(
    api.notifications.queries.fetchNotificationsForPerson,
    {}
  );
  expect(notifications).toContainEqual(
    expect.objectContaining({
      eventId: f.eventId,
      discordSyncError: expect.stringContaining('server 100'),
    })
  );
});

it('waits for a date and automatically retries a rejected create', async () => {
  const f = await setup();
  await f.auth.mutation(api.addons.mutations.enableAddon, {
    ...f.addon,
    config: f.config,
  });
  await f.drain();
  expect(f.remoteEvents.size).toBe(0);
  let attempts = 0;
  let rejectedSignal: AbortSignal | null | undefined;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/scheduled-events') && init?.method === 'GET')
      return Response.json([]);
    if (
      init?.method === 'POST' &&
      url.endsWith('/scheduled-events') &&
      ++attempts === 1
    ) {
      rejectedSignal = init.signal;
      return new Response(null, { status: 429 });
    }
    return f.provider(url, init);
  });
  await f.chooseDate();
  await f.drain();
  expect(attempts).toBe(2);
  vi.advanceTimersByTime(15000);
  expect(rejectedSignal?.aborted).toBe(false);
  expect(await f.info()).toMatchObject({ status: 'synced', error: null });
});

async function published() {
  const f = await setup();
  await f.chooseDate();
  await f.auth.mutation(api.addons.mutations.enableAddon, {
    ...f.addon,
    config: f.config,
  });
  await f.drain();
  return f;
}

it('retains a failed deletion after disable, alerts the organizer and lets them retry', async () => {
  const f = await published();
  let attempts = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (init?.method === 'DELETE' && url.includes('/scheduled-events/')) {
      attempts++;
      return new Response(null, { status: 403 });
    }
    return f.provider(url, init);
  });
  await f.auth.mutation(api.addons.mutations.disableAddon, f.addon);
  await f.drain();
  expect(attempts).toBe(4);
  expect(await f.info()).toMatchObject({
    status: 'failed',
    discordEventId: 'scheduled-event',
    error: expect.stringContaining('delete'),
  });
  const { notifications } = await f.auth.query(
    api.notifications.queries.fetchNotificationsForPerson,
    {}
  );
  expect(notifications).toContainEqual(
    expect.objectContaining({
      eventId: f.eventId,
      discordSyncError: expect.stringContaining('delete'),
    })
  );
  vi.stubGlobal('fetch', f.provider);
  await f.auth.mutation(api.discord.mutations.retryDiscordSync, {
    eventId: f.eventId,
  });
  await f.drain();
  expect(f.remoteEvents.size).toBe(0);
  expect(await f.info()).toBeNull();
});

it.each([
  { disabled: false, responseLost: true },
  { disabled: true, responseLost: true },
  { disabled: true, responseLost: false },
])(
  'reconciles a delayed bot announcement (disabled=$disabled, responseLost=$responseLost)',
  async ({ disabled, responseLost }) => {
    let lookups = 0;
    const f = await setup();
    await f.chooseDate();
    let lost = true;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (
        url.endsWith('/scheduled-events') &&
        (!init?.method || init.method === 'GET')
      ) {
        if (++lookups === 1) return Response.json([]);
        const body = f.remoteEvents.get('scheduled-event');
        return Response.json([
          { ...body, id: 'copy', creator_id: 'visitor' },
          { ...body, id: 'scheduled-event', creator_id: 'bot' },
        ]);
      }
      const response = await f.provider(url, init);
      if (
        init?.method === 'POST' &&
        url.endsWith('/scheduled-events') &&
        lost
      ) {
        lost = false;
        if (disabled)
          await f.auth.mutation(api.addons.mutations.disableAddon, f.addon);
        if (responseLost) throw new TypeError('Connection closed');
        return new Response(null, { status: 503 });
      }
      return response;
    });
    await f.auth.mutation(api.addons.mutations.enableAddon, {
      ...f.addon,
      config: f.config,
    });
    await f.drain();
    expect(
      f.effects.filter(
        e => e.method === 'POST' && e.path.endsWith('/scheduled-events')
      )
    ).toHaveLength(1);
    expect(lookups).toBe(2);
    if (disabled) {
      expect(f.remoteEvents.size).toBe(0);
      return;
    }
    expect(await f.info()).toMatchObject({
      status: 'synced',
      discordEventId: 'scheduled-event',
    });
  }
);

it('recreates a missing Discord event with the latest details after a failed update', async () => {
  const f = await published();
  f.remoteEvents.clear();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (init?.method === 'PATCH')
      return Response.json({ code: 10070 }, { status: 404 });
    return f.provider(url, init);
  });
  await f.auth.mutation(api.events.mutations.updateEvent, {
    eventId: f.eventId,
    title: 'New title',
  });
  await f.drain();
  expect(f.remoteEvents.get('scheduled-event')).toMatchObject({
    name: 'New title',
  });
  expect(await f.info()).toMatchObject({ status: 'synced', error: null });
});

it('retries deletion even after the Event and its add-on records are gone', async () => {
  const f = await published();
  let attempts = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (
      init?.method === 'DELETE' &&
      url.includes('/scheduled-events/') &&
      ++attempts === 1
    )
      return new Response(null, { status: 503 });
    return f.provider(url, init);
  });
  await f.auth.mutation(api.events.mutations.deleteEvent, {
    eventId: f.eventId,
  });
  await f.drain();
  expect(attempts).toBe(2);
  expect(f.remoteEvents.size).toBe(0);
});

it('bounds retries when Discord keeps rejecting creates and clears the failure on disable', async () => {
  const f = await setup();
  await f.chooseDate();
  let attempts = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/scheduled-events')) {
      if (init?.method === 'GET') return Response.json([]);
      if (++attempts <= 5) return new Response(null, { status: 429 });
    }
    return f.provider(url, init);
  });
  await f.auth.mutation(api.addons.mutations.enableAddon, {
    ...f.addon,
    config: f.config,
  });
  await f.drain();
  expect(attempts).toBe(4);
  expect(await f.info()).toMatchObject({ status: 'failed' });
  await f.auth.mutation(api.addons.mutations.disableAddon, f.addon);
  await f.drain();
  expect(await f.info()).toBeNull();
});

it('removes an announcement accepted by Discord while its organizer disabled publication', async () => {
  const f = await setup();
  await f.chooseDate();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const response = await f.provider(url, init);
    if (init?.method === 'POST' && url.endsWith('/scheduled-events')) {
      await f.auth.mutation(api.addons.mutations.disableAddon, f.addon);
    }
    return response;
  });
  await f.auth.mutation(api.addons.mutations.enableAddon, {
    ...f.addon,
    config: f.config,
  });
  await f.drain();
  expect(
    f.effects
      .filter(e => e.path.includes('/scheduled-events'))
      .map(e => e.method)
  ).toEqual(['POST', 'DELETE']);
  expect(await f.info()).toBeNull();
  expect(f.remoteEvents.size).toBe(0);
});

it('retries a same-server privacy change without leaking earlier details or posting twice', async () => {
  const f = await setup();
  const config = {
    ...f.config,
    publicationMode: 'full' as const,
    admissionEnabled: true,
  };
  await f.auth.mutation(api.addons.mutations.enableAddon, {
    ...f.addon,
    config,
  });
  await f.chooseDate();
  await f.drain();
  expect(f.remoteEvents.get('scheduled-event')).toMatchObject({
    description: expect.stringContaining('Door code\n\nJoin on Groupi: '),
    entity_metadata: { location: 'Private address' },
  });
  let attempts = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (init?.method === 'PATCH' && ++attempts === 1)
      return new Response(null, { status: 503 });
    return f.provider(url, init);
  });
  await f.auth.mutation(api.addons.mutations.updateAddonConfig, {
    ...f.addon,
    config: {
      ...config,
      publicationMode: 'limited',
      admissionMode: 'approval',
    },
  });
  await f.drain();
  expect(attempts).toBe(2);
  const announcement = f.remoteEvents.get('scheduled-event');
  expect(announcement).toMatchObject({
    description: expect.stringMatching(
      /^Request to join on Groupi: https?:\/\/[^/]+\/event\/[^?]+$/
    ),
    entity_metadata: { location: 'See Groupi' },
  });
  expect(JSON.stringify(announcement)).not.toMatch(/Door code|Private address/);
  expect(
    f.effects.filter(
      e => e.method === 'POST' && e.path.endsWith('/scheduled-events')
    )
  ).toHaveLength(1);
  expect(await f.info()).toMatchObject({ status: 'synced', error: null });
});

it.each(['before', 'during'])(
  'removes only the bot announcement when a lost POST response occurs %s Event deletion',
  async timing => {
    const f = await setup();
    await f.chooseDate();
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (init.method === 'GET' && url.endsWith('/scheduled-events')) {
        const body = f.remoteEvents.get('scheduled-event');
        return Response.json([
          { ...body, id: 'copy', creator_id: 'visitor' },
          { ...body, id: 'scheduled-event', creator_id: 'bot' },
        ]);
      }
      const response = await f.provider(url, init);
      if (init.method === 'POST' && url.endsWith('/scheduled-events')) {
        if (timing === 'during')
          await f.auth.mutation(api.events.mutations.deleteEvent, {
            eventId: f.eventId,
          });
        throw new TypeError('Lost response');
      }
      return response;
    });
    await f.auth.mutation(api.addons.mutations.enableAddon, {
      ...f.addon,
      config: f.config,
    });
    if (timing === 'before') {
      await vi.advanceTimersByTimeAsync(0);
      await f.t.finishInProgressScheduledFunctions();
      expect(f.remoteEvents.size).toBe(1);
      await f.auth.mutation(api.events.mutations.deleteEvent, {
        eventId: f.eventId,
      });
    }
    await f.drain();
    expect(f.remoteEvents.size).toBe(0);
    expect(
      f.effects.filter(e => e.method === 'DELETE').map(e => e.path)
    ).toEqual(['/guilds/100/scheduled-events/scheduled-event']);
  }
);

it('retains the remote target and organizer when deletion follows a failed disable', async () => {
  const f = await published();
  const attempts: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (init.method === 'DELETE') {
      attempts.push(url);
      return new Response(null, { status: 403 });
    }
    return f.provider(url, init);
  });
  await f.auth.mutation(api.addons.mutations.disableAddon, f.addon);
  await vi.advanceTimersByTimeAsync(0);
  await f.t.finishInProgressScheduledFunctions();
  expect(attempts).toHaveLength(1);
  await f.auth.mutation(api.events.mutations.deleteEvent, {
    eventId: f.eventId,
  });
  await f.drain();
  expect(attempts.length).toBeGreaterThan(1);
  const { notifications } = await f.auth.query(
    api.notifications.queries.fetchNotificationsForPerson,
    {}
  );
  expect(notifications).toContainEqual(
    expect.objectContaining({
      discordSyncError: expect.stringContaining(
        'https://discord.com/events/100/scheduled-event'
      ),
    })
  );
});

it('warns the organizer if the bot cannot identify its announcement after deletion', async () => {
  const f = await setup();
  await f.chooseDate();
  let lookups = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (init.method === 'GET' && url.endsWith('/scheduled-events')) {
      lookups++;
      return Response.json([
        {
          ...f.remoteEvents.get('scheduled-event'),
          id: 'copy',
          creator_id: 'visitor',
        },
      ]);
    }
    const response = await f.provider(url, init);
    if (init.method === 'POST' && url.endsWith('/scheduled-events')) {
      await f.auth.mutation(api.events.mutations.deleteEvent, {
        eventId: f.eventId,
      });
      throw new TypeError('Lost response');
    }
    return response;
  });
  await f.auth.mutation(api.addons.mutations.enableAddon, {
    ...f.addon,
    config: f.config,
  });
  await f.drain();
  expect(lookups).toBe(3);
  expect(f.effects.some(e => e.method === 'DELETE')).toBe(false);
  const { notifications } = await f.auth.query(
    api.notifications.queries.fetchNotificationsForPerson,
    {}
  );
  expect(notifications).toContainEqual(
    expect.objectContaining({
      discordSyncError: expect.stringContaining('server 100'),
    })
  );
});

it('ignores a failed disable retry after publication resumes with limited details', async () => {
  const f = await published();
  let deletes = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (init.method === 'DELETE' && ++deletes === 1)
      return new Response(null, { status: 503 });
    return f.provider(url, init);
  });
  await f.auth.mutation(api.addons.mutations.disableAddon, f.addon);
  await vi.advanceTimersByTimeAsync(0);
  await f.t.finishInProgressScheduledFunctions();
  expect(deletes).toBe(1);
  await f.auth.mutation(api.addons.mutations.enableAddon, {
    ...f.addon,
    config: { ...f.config, publicationMode: 'limited' },
  });
  await f.drain();
  expect(deletes).toBe(1);
  expect(f.remoteEvents.get('scheduled-event')).toMatchObject({
    entity_metadata: { location: 'See Groupi' },
  });
});
