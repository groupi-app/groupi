import { afterEach, expect, it, vi } from 'vitest';
import { api, components } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestEventWithUser, createTestInstance } from './test_helpers';

const route = '/discord/interactions';
const origin = 'https://groupi.example';
const secret = 'discord-interaction-test-secret-at-least-32-characters';
const firstDiscordId = '111111111111111111';
const secondDiscordId = '222222222222222222';

function hex(value: ArrayBuffer) {
  return Array.from(new Uint8Array(value), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

async function setup() {
  const t = createTestInstance();
  registerBetterAuth(t);
  const keys = await crypto.subtle.generateKey('Ed25519', true, [
    'sign',
    'verify',
  ]);
  vi.stubEnv(
    'DISCORD_PUBLIC_KEY',
    hex(await crypto.subtle.exportKey('raw', keys.publicKey))
  );
  vi.stubEnv('SITE_URL', origin);
  vi.stubEnv('BETTER_AUTH_SECRET', secret);
  vi.stubEnv('DISCORD_CLIENT_ID', 'test-discord-client');
  vi.stubEnv('DISCORD_CLIENT_SECRET', 'test-discord-secret');
  vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'test-google-secret');

  async function requestInteraction(
    payload: object,
    options: { timestamp?: number; transmitted?: object } = {}
  ) {
    const body = JSON.stringify(payload);
    const timestamp = String(
      options.timestamp ?? Math.floor(Date.now() / 1000)
    );
    const signature = await crypto.subtle.sign(
      'Ed25519',
      keys.privateKey,
      new TextEncoder().encode(timestamp + body)
    );
    return t.fetch(route, {
      method: 'POST',
      body: options.transmitted ? JSON.stringify(options.transmitted) : body,
      headers: {
        'X-Signature-Ed25519': hex(signature),
        'X-Signature-Timestamp': timestamp,
      },
    });
  }

  function command(discordUserId: string, inGuild = true) {
    const user = { id: discordUserId };
    return requestInteraction({
      id: crypto.randomUUID(),
      type: 2,
      ...(inGuild ? { member: { user } } : { user }),
      data: { name: 'event', options: [{ type: 1, name: 'list' }] },
    });
  }

  async function link(discordUserId: string, userId: string) {
    await t.mutation(components.betterAuth.adapter.create, {
      input: {
        model: 'account',
        data: {
          providerId: 'discord',
          accountId: discordUserId,
          userId,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
    });
  }

  return { t, link, command, requestInteraction };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('acknowledges a signed Discord ping and rejects tampered or expired requests', async () => {
  const { requestInteraction } = await setup();
  const ping = await requestInteraction({ type: 1 });
  expect(ping.status).toBe(200);
  await expect(ping.json()).resolves.toEqual({ type: 1 });

  const tampered = await requestInteraction(
    { type: 1 },
    { transmitted: { type: 2 } }
  );
  expect(tampered.status).toBe(401);
  const stale = await requestInteraction(
    { type: 1 },
    { timestamp: Math.floor(Date.now() / 1000) - 301 }
  );
  expect(stale.status).toBe(401);
});

async function sessionCookie(token: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(token)
  );
  const value = `${token}.${btoa(String.fromCharCode(...new Uint8Array(signature)))}`;
  return `__Secure-better-auth.session_token=${encodeURIComponent(value)}`;
}

it('privately lists only the invoking linked member’s upcoming and voting events with DMs off', async () => {
  const { t, link, command } = await setup();
  const upcoming = await createTestEventWithUser(t, {
    eventTitle: 'Upcoming picnic',
  });
  const voting = await createTestEventWithUser(t, {
    eventTitle: 'Choosing a date',
  });
  const past = await createTestEventWithUser(t, { eventTitle: 'Past picnic' });
  const secondEvent = await createTestEventWithUser(t, {
    eventTitle: 'Another person’s concert',
  });
  const first = await createAuthAccount(t, 'first-discord', upcoming.personId);
  const second = await createAuthAccount(
    t,
    'second-discord',
    secondEvent.personId
  );
  await link(firstDiscordId, first.user._id);
  await link(secondDiscordId, second.user._id);

  const now = Date.now();
  await t.run(async ctx => {
    await ctx.db.patch(upcoming.eventId, { chosenDateTime: now + 60_000 });
    await ctx.db.patch(past.eventId, {
      chosenDateTime: now - 60_000,
      chosenEndDateTime: now - 30_000,
    });
    await ctx.db.patch(secondEvent.eventId, { chosenDateTime: now + 60_000 });
    await ctx.db.insert('potentialDateTimes', {
      eventId: voting.eventId,
      dateTime: now + 120_000,
    });
    for (const eventId of [past.eventId, voting.eventId]) {
      await ctx.db.insert('memberships', {
        eventId,
        personId: first.personId,
        role: 'ATTENDEE',
        rsvpStatus: 'PENDING',
      });
    }
  });

  const firstResponse = await command(firstDiscordId);
  expect(firstResponse.status).toBe(200);
  const firstReply = await firstResponse.json();
  expect(firstReply).toMatchObject({ type: 4, data: { flags: 64 } });
  expect(firstReply.data.content).toContain('Upcoming picnic');
  expect(firstReply.data.content).toContain('Choosing a date');
  expect(firstReply.data.content).not.toContain('Past picnic');
  expect(firstReply.data.content).not.toContain('Another person’s concert');

  const secondResponse = await command(secondDiscordId, false);
  expect(secondResponse.status).toBe(200);
  const secondReply = await secondResponse.json();
  expect(secondReply).toMatchObject({ type: 4, data: { flags: 64 } });
  expect(secondReply.data.content).toContain('Another person’s concert');
  expect(secondReply.data.content).not.toContain('Upcoming picnic');
  expect(secondReply.data.content).not.toContain('Choosing a date');
});

it('continues the private list only after Groupi confirms the same Discord identity', async () => {
  const { t, link, command, requestInteraction } = await setup();
  const event = await createTestEventWithUser(t, {
    eventTitle: 'Private game night',
  });
  const owner = await createAuthAccount(t, 'discord-owner', event.personId);
  const other = await createAuthAccount(t, 'discord-other');
  await link(secondDiscordId, other.user._id);
  await t.run(ctx =>
    ctx.db.patch(event.eventId, { chosenDateTime: Date.now() + 60_000 })
  );

  const reply = await (await command(firstDiscordId)).json();
  expect(reply).toMatchObject({ type: 4, data: { flags: 64 } });
  expect(reply.data.content).not.toContain('Private game night');
  const continuation = new URL(reply.data.components[0].components[0].url);
  expect(continuation.origin + continuation.pathname).toBe(
    'https://groupi.example/discord/connect'
  );
  const state = continuation.searchParams.get('state') ?? '';

  await expect(
    other.auth.query(api.discordInteractions.link.confirm, { state })
  ).resolves.toEqual({ status: 'link_required' });
  await expect(
    owner.auth.query(api.discordInteractions.link.confirm, { state })
  ).resolves.toEqual({ status: 'link_required' });

  const cookie = await sessionCookie(owner.session.token);
  const returnTo = continuation.pathname + continuation.search;
  const authorization = await t.fetch('/api/auth/link-social', {
    method: 'POST',
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify({
      provider: 'discord',
      callbackURL: returnTo,
      disableRedirect: true,
    }),
  });
  expect(authorization.status).toBe(200);
  const destination = new URL((await authorization.json()).url);
  const oauthState = destination.searchParams.get('state');
  const oauthCookie = authorization.headers
    .getSetCookie()
    .map(value => value.split(';')[0])
    .join('; ');
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async input => {
      if (String(input) === 'https://discord.com/api/oauth2/token')
        return Response.json({
          access_token: 'fixture-discord-token',
          token_type: 'Bearer',
          expires_in: 3600,
          scope: 'identify email guilds',
        });
      if (
        decodeURIComponent(String(input)) ===
        'https://discord.com/api/users/@me'
      )
        return Response.json({
          id: firstDiscordId,
          username: 'dungeon-master',
          discriminator: '0',
          avatar: null,
          email: owner.user.email,
          verified: true,
        });
      throw new Error(`Unexpected OAuth request ${input}`);
    })
  );
  const callback = await t.fetch(
    `/api/auth/callback/discord?code=provider-code&state=${oauthState}`,
    { headers: { cookie: `${cookie}; ${oauthCookie}` } }
  );
  expect(callback.status).toBe(302);
  expect(callback.headers.get('location')).toBe(returnTo);
  await expect(
    owner.auth.query(api.discordInteractions.link.confirm, { state })
  ).resolves.toMatchObject({
    status: 'confirmed',
    events: [{ id: event.eventId, title: 'Private game night' }],
  });
  await expect(
    other.auth.query(api.discordInteractions.link.confirm, { state })
  ).resolves.toEqual({ status: 'link_required' });
  await expect(
    owner.auth.query(api.discordInteractions.link.confirm, {
      state: state + '0',
    })
  ).resolves.toEqual({ status: 'expired' });
  const button = reply.data.components[0].components.find(
    (component: { custom_id?: string }) => component.custom_id
  );
  expect(button.label).toBe('Show my events');
  for (const [discordUserId, canSeeTitle] of [
    [firstDiscordId, true],
    [secondDiscordId, false],
  ] as const) {
    const refreshed = await requestInteraction({
      type: 3,
      user: { id: discordUserId },
      data: { custom_id: button.custom_id },
    });
    const privateList = await refreshed.json();
    expect(privateList).toMatchObject({ type: 4, data: { flags: 64 } });
    expect(privateList.data.content.includes('Private game night')).toBe(
      canSeeTitle
    );
  }
});

function inviteInteraction(
  type: 2 | 4,
  discordUserId: string,
  options: Array<{
    name: string;
    type: number;
    value: string | number;
    focused?: boolean;
  }>
) {
  return {
    type,
    id: '333333333333333333',
    user: { id: discordUserId },
    context: 2,
    data: { name: 'event', options: [{ type: 1, name: 'invite', options }] },
  };
}

it('privately suggests only matching events the invoking account can invite to', async () => {
  const { t, link, requestInteraction } = await setup();
  const allowed = await createTestEventWithUser(t, {
    eventTitle: 'Picnic Alpha',
  });
  const restricted = await createTestEventWithUser(t, {
    eventTitle: 'Picnic Beta',
  });
  const first = await createAuthAccount(t, 'invite-first', allowed.personId);
  const second = await createAuthAccount(
    t,
    'invite-second',
    restricted.personId
  );
  await link(firstDiscordId, first.user._id);
  await link(secondDiscordId, second.user._id);
  await t.run(async ctx => {
    await ctx.db.patch(restricted.eventId, {
      permissions: { inviteMembers: 'ORGANIZER' },
    });
    await ctx.db.insert('memberships', {
      eventId: restricted.eventId,
      personId: allowed.personId,
      role: 'ATTENDEE',
      rsvpStatus: 'PENDING',
    });
  });
  for (const [discordId, event, expected] of [
    [firstDiscordId, allowed, 'Picnic Alpha'],
    [secondDiscordId, restricted, 'Picnic Beta'],
  ] as const) {
    const reply = await requestInteraction(
      inviteInteraction(4, discordId, [
        { type: 3, name: 'event', value: 'picn', focused: true },
      ])
    );
    await expect(reply.json()).resolves.toEqual({
      type: 8,
      data: { choices: [{ name: expected, value: event.eventId }] },
    });
  }
});

it('shares a fresh unlimited invite publicly and reuses it on concurrent delivery', async () => {
  const { t, link, requestInteraction } = await setup();
  const event = await createTestEventWithUser(t, { eventTitle: 'Board games' });
  const host = await createAuthAccount(t, 'public-invite-host', event.personId);
  const guest = await createAuthAccount(t, 'public-invite-guest');
  await link(firstDiscordId, host.user._id);
  const payload = inviteInteraction(2, firstDiscordId, [
    { name: 'event', type: 3, value: event.eventId },
  ]);
  const [first, retry] = await Promise.all([
    requestInteraction(payload).then(reply => reply.json()),
    requestInteraction(payload).then(reply => reply.json()),
  ]);
  expect(first).toEqual({
    type: 4,
    data: {
      content: expect.stringMatching(
        /^Board games\n<https:\/\/groupi\.example\/invite\/[^>]+>$/
      ),
      allowed_mentions: { parse: [] },
    },
  });
  expect(retry).toEqual(first);
  const token = first.data.content.match(/\/invite\/([^>]+)>/)[1];
  const { invites } = await host.auth.query(
    api.invites.queries.getEventInvites,
    {
      eventId: event.eventId,
    }
  );
  expect(invites).toHaveLength(1);
  expect(invites[0].usesTotal).toBeUndefined();
  expect(invites[0].expiresAt).toBeUndefined();
  await expect(
    host.auth.mutation(api.invites.mutations.acceptInvite, { token })
  ).resolves.toMatchObject({
    alreadyMember: true,
    event: { id: event.eventId },
  });
  await expect(
    guest.auth.mutation(api.invites.mutations.acceptInvite, { token })
  ).resolves.toMatchObject({
    alreadyMember: false,
    event: { id: event.eventId },
  });
});

it('hands back a private copyable link when a server disallows public external app responses', async () => {
  const { t, link, requestInteraction } = await setup();
  const event = await createTestEventWithUser(t, { eventTitle: 'Dinner' });
  const host = await createAuthAccount(
    t,
    'private-invite-host',
    event.personId
  );
  const firstGuest = await createAuthAccount(t, 'limited-invite-first');
  const secondGuest = await createAuthAccount(t, 'limited-invite-second');
  await link(firstDiscordId, host.user._id);
  const expiresAt = Date.now() + 600_000;
  const payload = inviteInteraction(2, firstDiscordId, [
    { name: 'event', type: 3, value: event.eventId },
    { name: 'max_uses', type: 4, value: 1 },
    { name: 'expires', type: 3, value: new Date(expiresAt).toISOString() },
  ]);
  const reply = await requestInteraction({
    ...payload,
    user: undefined,
    member: { user: payload.user, permissions: '2048' },
    context: 0,
    app_permissions: '2048',
    authorizing_integration_owners: { '1': firstDiscordId },
  }).then(response => response.json());
  expect(reply).toMatchObject({
    type: 4,
    data: {
      flags: 64,
      content: expect.stringContaining('was not posted'),
    },
  });
  const url = new URL(reply.data.content.match(/<([^>]+)>/)[1]);
  const token = url.pathname.split('/').at(-1)!;
  const { invites } = await host.auth.query(
    api.invites.queries.getEventInvites,
    {
      eventId: event.eventId,
    }
  );
  expect(invites).toMatchObject([{ token, usesTotal: 1, expiresAt }]);
  await expect(
    firstGuest.auth.mutation(api.invites.mutations.acceptInvite, { token })
  ).resolves.toMatchObject({
    alreadyMember: false,
    event: { id: event.eventId },
  });
  await expect(
    secondGuest.auth.mutation(api.invites.mutations.acceptInvite, { token })
  ).rejects.toThrow('Invite has no uses remaining');
});

it('rechecks event permission when submitting a previously suggested invite', async () => {
  const { t, link, requestInteraction } = await setup();
  const event = await createTestEventWithUser(t, {
    eventTitle: 'Private concert',
  });
  const organizer = await createAuthAccount(
    t,
    'invite-organizer',
    event.personId
  );
  const attendee = await createAuthAccount(t, 'invite-attendee');
  await link(firstDiscordId, attendee.user._id);
  await t.run(async ctx => {
    await ctx.db.patch(event.eventId, {
      permissions: { inviteMembers: 'EVERYONE' },
    });
    await ctx.db.insert('memberships', {
      eventId: event.eventId,
      personId: attendee.personId,
      role: 'ATTENDEE',
      rsvpStatus: 'PENDING',
    });
  });
  const choice = { name: 'event', type: 3, value: event.eventId };
  const picks = await requestInteraction(
    inviteInteraction(4, firstDiscordId, [
      { ...choice, value: 'concert', focused: true },
    ])
  );
  await expect(picks.json()).resolves.toMatchObject({
    data: { choices: [{ value: event.eventId }] },
  });
  await t.run(ctx =>
    ctx.db.patch(event.eventId, { permissions: { inviteMembers: 'ORGANIZER' } })
  );
  const submission = await requestInteraction(
    inviteInteraction(2, firstDiscordId, [choice])
  );
  await expect(submission.json()).resolves.toMatchObject({
    type: 4,
    data: {
      flags: 64,
      content: 'Choose an event you have permission to invite people to.',
    },
  });
  await expect(
    organizer.auth.query(api.invites.queries.getEventInvites, {
      eventId: event.eventId,
    })
  ).resolves.toMatchObject({ invites: [] });
});
