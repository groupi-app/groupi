import { afterEach, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import {
  createTestEventWithMultipleUsers,
  createTestEventWithUser,
  createTestInstance,
  createTestUser,
} from './test_helpers';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('shares attendee votes and confirms the reviewed date across two Activity sessions and Groupi', async () => {
  const app = '123456789012345678';
  const instanceId = 'i-123-gc-456-789';
  const signingKey = await crypto.subtle.generateKey('Ed25519', true, [
    'sign',
    'verify',
  ]);
  const publicKey = new Uint8Array(
    await crypto.subtle.exportKey('raw', signingKey.publicKey)
  );
  const hex = (value: Uint8Array) =>
    Array.from(value, b => b.toString(16).padStart(2, '0')).join('');
  vi.stubEnv('DISCORD_ACTIVITY_PUBLIC_KEY', hex(publicKey));
  vi.stubEnv('DISCORD_ACTIVITY_CLIENT_ID', app);
  vi.stubEnv('DISCORD_ACTIVITY_CLIENT_SECRET', 'discord-activity-secret');
  vi.stubEnv('DISCORD_ACTIVITY_BOT_TOKEN', 'discord-activity-bot');
  const t = createTestInstance();
  registerBetterAuth(t);
  const { eventId, organizer, attendee } =
    await createTestEventWithMultipleUsers(t, { eventTitle: 'Dinner plans' });
  const passed = await createTestEventWithUser(t, {
    eventTitle: 'Expired plans',
  });
  await t.run(async ctx => {
    await ctx.db.insert('memberships', {
      eventId: passed.eventId,
      personId: organizer.personId,
      role: 'ATTENDEE',
      rsvpStatus: 'PENDING',
    });
    await ctx.db.insert('potentialDateTimes', {
      eventId: passed.eventId,
      dateTime: Date.now() - 60_000,
    });
  });
  const absent = await createTestUser(t, { username: 'absent' });
  const outsider = await createTestUser(t, { username: 'outsider' });
  const organizerAccount = await createAuthAccount(
    t,
    'organizer',
    organizer.personId
  );
  const linkedAccounts = [
    organizerAccount.user._id,
    attendee.userId,
    outsider.userId,
  ];
  for (const [index, userId] of linkedAccounts.entries()) {
    await t.mutation(components.betterAuth.adapter.create, {
      input: {
        model: 'account',
        data: {
          userId,
          providerId: 'discord',
          accountId: String(index + 1),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
    });
  }
  const optionId = await t.run(async ctx => {
    const date = await ctx.db.insert('potentialDateTimes', {
      eventId,
      dateTime: 1893492000000,
    });
    const membershipId = await ctx.db.insert('memberships', {
      eventId,
      personId: absent.personId,
      role: 'ATTENDEE',
      rsvpStatus: 'PENDING',
    });
    await ctx.db.insert('availabilities', {
      membershipId,
      potentialDateTimeId: date,
      status: 'YES',
      note: 'Private note',
    });
    return date;
  });

  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : String(input))
        .pathname;
      const auth = new Headers(init?.headers).get('authorization');
      if (path === '/api/v10/interactions/101/entry-point-token/callback') {
        expect(new URL(String(input)).searchParams.get('with_response')).toBe(
          'true'
        );
        expect(JSON.parse(String(init?.body))).toEqual({ type: 12 });
        return Response.json({
          interaction: { activity_instance_id: instanceId },
        });
      }
      if (path === '/api/v10/oauth2/token') {
        const body = new URLSearchParams(String(init?.body));
        expect(body.get('client_secret')).toBe('discord-activity-secret');
        return Response.json({
          access_token: body.get('code'),
          expires_in: 3600,
        });
      }
      if (path === '/api/v10/users/@me')
        return Response.json({ id: auth?.split(' ')[1] });
      expect(path).toBe(
        `/api/v10/applications/${app}/activity-instances/${instanceId}`
      );
      expect(auth).toBe('Bot discord-activity-bot');
      return Response.json({
        application_id: app,
        instance_id: instanceId,
        users: ['1', '2', '3'],
      });
    })
  );

  async function post(body: object, token?: string) {
    return t.fetch('/api/discord-activity', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  async function join(code: string) {
    const response = await post({ action: 'join', code, instanceId });
    expect(response.status).toBe(200);
    const data: { sessionToken: string } = await response.json();
    return data.sessionToken;
  }

  // Joining before the launch callback is persisted must not grant selection.
  const second = await join('2');
  const launching = await post({ action: 'read' }, second);
  expect(launching.status).toBe(202);
  expect(await launching.json()).toEqual({ status: 'launching' });

  const interaction = JSON.stringify({
    type: 2,
    application_id: app,
    id: '101',
    token: 'entry-point-token',
    data: { type: 4 },
    member: { user: { id: '1' } },
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signed = new Uint8Array(
    await crypto.subtle.sign(
      'Ed25519',
      signingKey.privateKey,
      new TextEncoder().encode(timestamp + interaction)
    )
  );
  async function invokeLaunch(signature: string) {
    return t.fetch('/api/discord-activity/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature-Timestamp': timestamp,
        'X-Signature-Ed25519': signature,
      },
      body: interaction,
    });
  }
  expect((await invokeLaunch('00'.repeat(64))).status).toBe(401);
  const acknowledged = await invokeLaunch(hex(signed));
  expect(acknowledged.status).toBe(202);
  expect(await acknowledged.text()).toBe('');
  const starter = await join('1');
  expect(await (await post({ action: 'read' }, starter)).json()).toEqual({
    status: 'select',
    events: [{ id: eventId, title: 'Dinner plans' }],
  });
  expect(await (await post({ action: 'read' }, second)).json()).toEqual({
    status: 'waiting',
  });
  expect((await post({ action: 'select', eventId }, second)).status).toBe(403);
  expect(
    (await post({ action: 'select', eventId: passed.eventId }, starter)).status
  ).toBe(403);
  expect((await post({ action: 'select', eventId }, starter)).status).toBe(200);
  for (const token of [starter, second]) {
    expect(await (await post({ action: 'read' }, token)).json()).toEqual({
      status: 'ready',
      event: { id: eventId, title: 'Dinner plans', timezone: 'UTC' },
      canConfirm: token === starter,
      options: [
        {
          id: optionId,
          dateTime: 1893492000000,
          endDateTime: null,
          ownStatus: 'PENDING',
          canVote: true,
          isFuture: true,
          summary: { yes: 1, maybe: 0, no: 0, pending: 2 },
        },
      ],
    });
  }

  const vote = (token: string, status: 'YES' | 'MAYBE' | 'NO') =>
    post({ action: 'vote', optionId, status }, token);
  expect((await vote(starter, 'NO')).status).toBe(200);
  await t.run(ctx =>
    ctx.db.patch(eventId, { permissions: { viewAttendeeList: 'ORGANIZER' } })
  );
  expect((await vote(second, 'YES')).status).toBe(200);
  expect(await (await post({ action: 'read' }, second)).json()).toMatchObject({
    status: 'ready',
    options: [{ ownStatus: 'YES', summary: null }],
  });
  await t.run(ctx => ctx.db.patch(eventId, { permissions: undefined }));
  expect((await vote(second, 'MAYBE')).status).toBe(200);
  for (const [token, ownStatus] of [
    [starter, 'NO'],
    [second, 'MAYBE'],
  ]) {
    expect(await (await post({ action: 'read' }, token)).json()).toMatchObject({
      options: [
        { ownStatus, summary: { yes: 1, maybe: 1, no: 1, pending: 0 } },
      ],
    });
  }

  const proposal = {
    action: 'confirm',
    optionId,
    dateTime: 1893492000000,
    endDateTime: null,
  };
  expect((await post(proposal, second)).status).toBe(403);
  expect(
    (await post({ ...proposal, dateTime: 1893492000001 }, starter)).status
  ).toBe(409);
  await t.run(async ctx =>
    ctx.db.patch(organizer.membershipId, { role: 'MODERATOR' })
  );
  expect((await post(proposal, starter)).status).toBe(403);
  expect(await (await post({ action: 'read' }, starter)).json()).toMatchObject({
    canConfirm: false,
  });
  await t.run(async ctx =>
    ctx.db.patch(organizer.membershipId, { role: 'ORGANIZER' })
  );
  expect((await post(proposal, starter)).status).toBe(200);
  expect((await post(proposal, starter)).status).toBe(409);
  expect((await vote(second, 'NO')).status).toBe(403);
  for (const token of [starter, second]) {
    expect(await (await post({ action: 'read' }, token)).json()).toMatchObject({
      status: 'confirmed',
      event: { chosenDateTime: 1893492000000, chosenEndDateTime: null },
    });
  }
  expect(
    await organizerAccount.auth.query(api.events.queries.getEvent, {
      eventId,
    })
  ).toMatchObject({ chosenDateTime: 1893492000000 });

  expect(
    await (await post({ action: 'read' }, await join('3'))).json()
  ).toEqual({
    status: 'denied',
    message:
      'You do not have access to the event selected for this planning session.',
  });
  expect((await post({ action: 'join', code: '4', instanceId })).status).toBe(
    403
  );
  await t.run(async ctx => ctx.db.delete(attendee.membershipId));
  expect(await (await post({ action: 'read' }, second)).json()).toMatchObject({
    status: 'denied',
  });
});

it('rejects stale Group Event registrations after rejoining and omits old votes', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const { eventId, organizer, attendee } =
    await createTestEventWithMultipleUsers(t);
  const owner = await createAuthAccount(t, 'group-owner', organizer.personId);
  const member = await createAuthAccount(t, 'group-member', attendee.personId);
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Discord planning Group',
  });
  const ownerDiscord = { instanceId: 'group-event', discordUserId: '101' };
  const attendeeDiscord = { ...ownerDiscord, discordUserId: '102' };
  for (const [userId, accountId] of [
    [owner.user._id, ownerDiscord.discordUserId],
    [member.user._id, attendeeDiscord.discordUserId],
  ]) {
    await t.mutation(components.betterAuth.adapter.create, {
      input: {
        model: 'account',
        data: {
          userId,
          providerId: 'discord',
          accountId,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
    });
  }
  const { optionId, oldMembershipId } = await t.run(async ctx => {
    const ownerMembership = await ctx.db
      .query('groupMemberships')
      .withIndex('by_groupId_and_personId', q =>
        q.eq('groupId', groupId).eq('personId', organizer.personId)
      )
      .unique();
    const oldMembershipId = await ctx.db.insert('groupMemberships', {
      groupId,
      personId: attendee.personId,
      role: 'MEMBER',
      joinedAt: Date.now(),
    });
    await ctx.db.patch(eventId, { category: 'GROUP', groupId });
    await ctx.db.patch(organizer.membershipId, {
      groupMembershipId: ownerMembership!._id,
    });
    await ctx.db.patch(attendee.membershipId, {
      groupMembershipId: oldMembershipId,
    });
    const optionId = await ctx.db.insert('potentialDateTimes', {
      eventId,
      dateTime: Date.now() + 60_000,
    });
    await ctx.db.insert('availabilities', {
      membershipId: attendee.membershipId,
      potentialDateTimeId: optionId,
      status: 'YES',
    });
    await ctx.db.insert('discordActivitySessions', {
      instanceId: ownerDiscord.instanceId,
      starterDiscordUserId: ownerDiscord.discordUserId,
      eventId,
    });
    return { optionId, oldMembershipId };
  });

  const read = internal.discordActivity.sessions.read;
  await expect(t.query(read, ownerDiscord)).resolves.toMatchObject({
    status: 'ready',
    options: [{ summary: { yes: 1, pending: 1 } }],
  });
  await expect(
    t.query(internal.discordInteractions.queries.choices, {
      discordUserId: ownerDiscord.discordUserId,
      search: '',
      mode: 'invite',
    })
  ).resolves.toMatchObject({ events: [] });

  await t.run(async ctx => {
    await ctx.db.delete(oldMembershipId);
    await ctx.db.insert('groupMemberships', {
      groupId,
      personId: attendee.personId,
      role: 'MEMBER',
      joinedAt: Date.now(),
    });
  });

  await expect(t.query(read, ownerDiscord)).resolves.toMatchObject({
    status: 'ready',
    options: [{ summary: { yes: 0, pending: 1 } }],
  });
  await expect(t.query(read, attendeeDiscord)).resolves.toMatchObject({
    status: 'denied',
  });
  await expect(
    t.query(internal.discordInteractions.queries.list, {
      discordUserId: attendeeDiscord.discordUserId,
      voting: true,
    })
  ).resolves.toMatchObject({ events: [] });
  await expect(
    t.mutation(internal.discordActivity.sessions.vote, {
      ...attendeeDiscord,
      optionId,
      status: 'NO',
    })
  ).resolves.toBe(false);
  await expect(
    t.mutation(internal.discordInteractions.availabilityDrafts.open, {
      discordUserId: attendeeDiscord.discordUserId,
      interactionId: 'group-voting',
      eventId,
    })
  ).resolves.toEqual({ kind: 'unavailable' });

  await t.run(ctx =>
    ctx.db.patch(eventId, { chosenDateTime: Date.now() + 60_000 })
  );
  await expect(
    t.mutation(internal.discordInteractions.rsvp.save, {
      discordUserId: attendeeDiscord.discordUserId,
      interactionId: 'group-rsvp',
      eventId,
      answer: 'YES',
    })
  ).resolves.toBeNull();
});
