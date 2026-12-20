import { afterEach, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { setup } from './delegated-protocol.helpers';
import { createAuthAccount } from './auth.helpers';

const { getSettings, testDelivery, disableDelivery, saveTypesForDelivery } =
  api.notifications.discordDm;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('requires a successful test before enabling Discord delivery and supports retry', async () => {
  const { t, owner } = await setup();
  const accountId = '123456789123456789';
  const now = Date.now();
  await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: 'account',
      data: {
        userId: owner.user._id,
        providerId: 'discord',
        accountId,
        createdAt: now,
        updatedAt: now,
      },
    },
  });
  vi.stubEnv('DISCORD_BOT_TOKEN', 'test-bot-token');

  let allowDm = false;
  const discord = vi.fn<typeof fetch>(async (input, init) => {
    expect(init?.method).toBe('POST');
    if (String(input).endsWith('/users/@me/channels')) {
      expect(JSON.parse(String(init?.body))).toEqual({
        recipient_id: accountId,
      });
      return Response.json({ id: '987654321987654321' });
    }
    expect(String(input)).toMatch(/\/channels\/987654321987654321\/messages$/);
    return allowDm
      ? Response.json({ id: '987654321987654322' })
      : Response.json({ code: 50007 }, { status: 403 });
  });
  vi.stubGlobal('fetch', discord);

  const initial = await owner.auth.query(getSettings, {});
  expect(initial).toMatchObject({
    status: 'off',
    types: ['EVENT_REMINDER', 'DATE_CHOSEN', 'DATE_CHANGED', 'DATE_RESET'],
  });
  expect(discord).not.toHaveBeenCalled();
  const selection = {
    linkedAccountId: initial.accounts[0].id,
    types: ['DATE_CHOSEN'],
  };
  await owner.auth.action(testDelivery, selection);
  expect(await owner.auth.query(getSettings, {})).toMatchObject({
    status: 'failed',
    types: ['DATE_CHOSEN'],
  });

  allowDm = true;
  await owner.auth.action(testDelivery, selection);
  expect(await owner.auth.query(getSettings, {})).toMatchObject({
    status: 'active',
    types: ['DATE_CHOSEN'],
  });
});

async function setupEventDelivery(types = ['DATE_CHOSEN', 'DATE_RESET']) {
  const { t, owner, event } = await setup();
  const attendee = await createAuthAccount(t, 'discord-attendee');
  const firstDate = Date.now() + 31 * 60_000;
  const { dateOption, membershipId } = await t.run(async ctx => {
    const membershipId = await ctx.db.insert('memberships', {
      eventId: event.eventId,
      personId: attendee.personId,
      role: 'ATTENDEE',
      rsvpStatus: 'PENDING',
    });
    const dateOption = await ctx.db.insert('potentialDateTimes', {
      eventId: event.eventId,
      dateTime: firstDate,
    });
    return { dateOption, membershipId };
  });
  const accountId = '234567891234567891';
  const now = Date.now();
  const linked = await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: 'account',
      data: {
        userId: attendee.user._id,
        providerId: 'discord',
        accountId,
        createdAt: now,
        updatedAt: now,
      },
    },
  });
  vi.stubEnv('DISCORD_BOT_TOKEN', 'test-bot-token');
  const messages: Record<string, unknown>[] = [];
  const attempts: Record<string, unknown>[] = [];
  const faults = { retryAfterSeconds: 0, block: false };
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      if (String(input).endsWith('/users/@me/channels')) {
        expect(JSON.parse(String(init?.body))).toEqual({
          recipient_id: accountId,
        });
        return Response.json({ id: '987654321987654321' });
      }
      expect(String(input)).toMatch(
        /\/channels\/987654321987654321\/messages$/
      );
      const message = JSON.parse(String(init?.body));
      attempts.push(message);
      if (faults.block) return Response.json({ code: 50007 }, { status: 403 });
      if (faults.retryAfterSeconds) {
        const retryAfterSeconds = faults.retryAfterSeconds;
        faults.retryAfterSeconds = 0;
        return Response.json(
          { retry_after: retryAfterSeconds },
          { status: 429 }
        );
      }
      messages.push(message);
      return Response.json({ id: '987654321987654322' });
    })
  );
  await attendee.auth.action(testDelivery, {
    linkedAccountId: linked._id,
    types,
  });
  const chooseDate = () =>
    owner.auth.mutation(api.events.mutations.chooseEventDate, {
      eventId: event.eventId,
      chosenDateTime: firstDate,
      potentialDateTimeId: dateOption,
    });
  const resetDate = () =>
    owner.auth.mutation(api.events.mutations.resetEventDate, {
      eventId: event.eventId,
    });
  const enableReminder = () =>
    owner.auth.mutation(api.addons.mutations.enableAddon, {
      eventId: event.eventId,
      addonType: 'reminders',
      config: { reminderOffset: '30_MINUTES' },
    });
  return {
    t,
    attendee,
    owner,
    eventId: event.eventId,
    dateOption,
    membershipId,
    firstDate,
    accountId,
    linked,
    chooseDate,
    resetDate,
    enableReminder,
    messages,
    attempts,
    faults,
  };
}

it('delivers a selected date confirmation without an add-on and suppresses pending DMs after opt-out', async () => {
  const { t, attendee, chooseDate, resetDate, messages } =
    await setupEventDelivery();
  vi.useFakeTimers();
  try {
    await chooseDate();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatchObject({
      content: expect.stringContaining('confirmed'),
      allowed_mentions: { parse: [] },
      components: [
        {
          components: [
            {
              label: 'Manage notifications',
              url: 'https://ui.example/settings/notifications',
            },
          ],
        },
        {
          components: [
            {
              label: 'Yes',
              custom_id: expect.stringMatching(/^groupi:event:rsvp:.+:YES$/),
            },
            {
              label: 'Maybe',
              custom_id: expect.stringMatching(/^groupi:event:rsvp:.+:MAYBE$/),
            },
            {
              label: 'No',
              custom_id: expect.stringMatching(/^groupi:event:rsvp:.+:NO$/),
            },
          ],
        },
      ],
    });
    await resetDate();
    await attendee.auth.mutation(disableDelivery, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(messages).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});

it('suppresses a queued Discord DM when active community exclusion still has membership cleanup pending', async () => {
  const { t, owner, attendee, eventId, chooseDate, messages } =
    await setupEventDelivery();
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Discord test group',
  });
  vi.useFakeTimers();
  try {
    await chooseDate();
    await t.run(ctx =>
      ctx.db.insert('communityExclusions', {
        groupId,
        personId: attendee.personId,
        actorId: owner.personId,
        active: true,
        generation: 1,
        operationId: 'discord-dm-exclusion',
        eventIds: [eventId],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        cleanup: 'blocked',
        conflicts: [],
      })
    );
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(messages).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it('treats a moved confirmed date as a date change for Discord DM delivery and retries', async () => {
  const { t, owner, eventId, firstDate, chooseDate, messages, faults } =
    await setupEventDelivery(['DATE_CHANGED']);
  vi.useFakeTimers();
  try {
    await chooseDate();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(messages).toHaveLength(1);
    const settings = await owner.auth.query(api.events.queries.getSettings, {
      eventId,
    });
    const startsAt = firstDate + 60 * 60_000;
    faults.retryAfterSeconds = 1;
    await owner.auth.mutation(api.events.mutations.saveSettings, {
      eventId,
      expectedRevision: settings.revision,
      patch: {
        date: { mode: 'SINGLE', start: startsAt, confirmedReset: true },
      },
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatchObject({
      content: expect.stringContaining(
        `has rescheduled to <t:${Math.floor(startsAt / 1000)}:F>`
      ),
      components: expect.arrayContaining([
        expect.objectContaining({
          components: expect.arrayContaining([
            expect.objectContaining({ label: 'Yes' }),
          ]),
        }),
      ]),
    });
  } finally {
    vi.useRealTimers();
  }
});

it('retries a rate limit, pauses on a definitive refusal, then resumes without replaying missed reminders', async () => {
  const types = ['DATE_CHOSEN', 'DATE_RESET', 'EVENT_REMINDER'];
  const {
    t,
    attendee,
    linked,
    chooseDate,
    resetDate,
    enableReminder,
    messages,
    faults,
  } = await setupEventDelivery(types);
  vi.useFakeTimers();
  try {
    faults.retryAfterSeconds = 1;
    await chooseDate();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(messages).toHaveLength(2);

    faults.block = true;
    await resetDate();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await attendee.auth.query(getSettings, {})).toMatchObject({
      status: 'paused',
      types,
    });

    const selection = {
      linkedAccountId: linked._id,
      types,
    };
    expect(await attendee.auth.action(testDelivery, selection)).toEqual({
      success: false,
    });
    expect(await attendee.auth.query(getSettings, {})).toMatchObject({
      status: 'paused',
      types,
    });

    faults.block = false;
    await chooseDate();
    await enableReminder();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const inbox = await attendee.auth.query(
      api.notifications.queries.fetchNotificationsForPerson,
      {}
    );
    expect(inbox.notifications).toContainEqual(
      expect.objectContaining({ type: 'EVENT_REMINDER' })
    );
    expect(messages).toHaveLength(2);
    expect(await attendee.auth.action(testDelivery, selection)).toEqual({
      success: true,
    });
    expect(await attendee.auth.query(getSettings, {})).toMatchObject({
      status: 'active',
      types,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(messages).toHaveLength(3);
    await resetDate();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(messages[3].content).toContain('voting again');
  } finally {
    vi.useRealTimers();
  }
});

it('does not retry after Discord asks Groupi to wait past the delivery window', async () => {
  const { t, attendee, chooseDate, attempts, faults } =
    await setupEventDelivery();
  vi.useFakeTimers();
  try {
    faults.retryAfterSeconds = 301;
    await chooseDate();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(attempts).toHaveLength(2);
    expect(attempts[1].content).toContain('confirmed');
    expect(await attendee.auth.query(getSettings, {})).toMatchObject({
      status: 'active',
    });
  } finally {
    vi.useRealTimers();
  }
});

it('does not retry a rate-limited delivery after the recipient turns off Discord DMs', async () => {
  const { t, attendee, chooseDate, attempts, faults } =
    await setupEventDelivery();
  vi.useFakeTimers();
  try {
    faults.retryAfterSeconds = 30;
    await chooseDate();
    await vi.advanceTimersByTimeAsync(1);
    await t.finishInProgressScheduledFunctions();
    expect(attempts).toHaveLength(2);
    expect(attempts[1].content).toContain('confirmed');

    await attendee.auth.mutation(disableDelivery, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(attempts).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});

it('keeps preferences through legacy settings saves and requires another test after replacing the linked account', async () => {
  const { t, attendee, linked, chooseDate, messages } =
    await setupEventDelivery();
  await attendee.auth.mutation(
    api.settings.mutations.saveNotificationSettings,
    {
      notificationMethods: [],
    }
  );
  expect(await attendee.auth.query(getSettings, {})).toMatchObject({
    status: 'active',
  });

  vi.useFakeTimers();
  try {
    await chooseDate();
    await attendee.auth.mutation(api.accounts.mutations.unlinkAccount, {
      accountId: linked._id,
    });
    const replacement = await t.mutation(components.betterAuth.adapter.create, {
      input: {
        model: 'account',
        data: {
          userId: attendee.user._id,
          providerId: 'discord',
          accountId: '345678912345678912',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
    });
    expect(await attendee.auth.query(getSettings, {})).toMatchObject({
      status: 'off',
      accounts: [{ id: replacement._id }],
    });
    await expect(
      attendee.auth.mutation(saveTypesForDelivery, {
        linkedAccountId: replacement._id,
        types: ['DATE_CHOSEN'],
      })
    ).rejects.toThrow('Send a new test message');
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(messages).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it('opens the private availability editor from the voting notification and saves only once', async () => {
  const {
    t,
    attendee,
    eventId,
    accountId,
    dateOption,
    chooseDate,
    resetDate,
    messages,
  } = await setupEventDelivery();
  vi.useFakeTimers();
  try {
    await chooseDate();
    await resetDate();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const vote = dmAction(messages[1], 'Edit availability');
    const interact = await signedDmInteraction(t, accountId);
    const editor = await interact(vote);
    expect(editor).toMatchObject({ type: 4, data: { flags: 64 } });
    const date = editor.data.components[0].components[0].custom_id;
    const edited = await interact(date, ['YES']);
    const save = dmAction(edited.data, 'Save availability');
    const availability = () =>
      attendee.auth.query(api.availability.queries.getEventAvailabilityData, {
        eventId,
      });
    expect((await availability()).potentialDateTimes[0].availabilities).toEqual(
      []
    );
    const first = await interact(save, undefined, '500');
    expect(first).toMatchObject({
      type: 7,
      data: { content: 'Your availability was saved in Groupi.' },
    });
    expect(
      (await availability()).potentialDateTimes[0].availabilities
    ).toMatchObject([{ status: 'YES' }]);

    await attendee.auth.mutation(
      api.availability.mutations.submitAvailability,
      {
        eventId,
        responses: [{ potentialDateTimeId: dateOption, status: 'NO' }],
      }
    );
    expect(await interact(save, undefined, '500')).toEqual(first);
    expect(
      (await availability()).potentialDateTimes[0].availabilities
    ).toMatchObject([{ status: 'NO' }]);
  } finally {
    vi.useRealTimers();
  }
});

function dmAction(message: Record<string, unknown>, label: string) {
  const rows = message.components as {
    components: { label?: string; custom_id?: string }[];
  }[];
  const id = rows
    .flatMap(row => row.components)
    .find(button => button.label === label)?.custom_id;
  if (!id) throw new Error(`Expected a Discord component labeled "${label}"`);
  return id;
}

async function signedDmInteraction(
  t: Awaited<ReturnType<typeof setupEventDelivery>>['t'],
  accountId: string
) {
  const keys = await crypto.subtle.generateKey('Ed25519', true, [
    'sign',
    'verify',
  ]);
  const hex = (bytes: ArrayBuffer) =>
    Array.from(new Uint8Array(bytes), byte =>
      byte.toString(16).padStart(2, '0')
    ).join('');
  const applicationId = '123456789123456788';
  vi.stubEnv('DISCORD_CLIENT_ID', applicationId);
  vi.stubEnv(
    'DISCORD_PUBLIC_KEY',
    hex(await crypto.subtle.exportKey('raw', keys.publicKey))
  );
  let nextId = 100;
  return async (
    custom_id: string,
    values?: string[],
    id = String(nextId++)
  ) => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({
      application_id: applicationId,
      id,
      type: 3,
      user: { id: accountId },
      data: { custom_id, values },
    });
    const signature = await crypto.subtle.sign(
      'Ed25519',
      keys.privateKey,
      new TextEncoder().encode(timestamp + body)
    );
    const response = await t.fetch('/discord/interactions', {
      method: 'POST',
      body,
      headers: {
        'X-Signature-Ed25519': hex(signature),
        'X-Signature-Timestamp': timestamp,
      },
    });
    expect(response.status).toBe(200);
    return response.json();
  };
}

it('offers RSVP from a stale voting DM and withholds event details after removal', async () => {
  const {
    t,
    attendee,
    owner,
    eventId,
    membershipId,
    accountId,
    firstDate,
    chooseDate,
    resetDate,
    messages,
  } = await setupEventDelivery();
  vi.useFakeTimers();
  try {
    await chooseDate();
    const finishDelivery = () => t.finishAllScheduledFunctions(vi.runAllTimers);
    await finishDelivery();
    await resetDate();
    await finishDelivery();
    const vote = dmAction(messages[2], 'Edit availability');

    await chooseDate();
    await finishDelivery();
    const interact = await signedDmInteraction(t, accountId);
    const confirmed = await interact(vote);
    expect(confirmed).toMatchObject({
      type: 4,
      data: {
        flags: 64,
        content: `Voting has closed. The confirmed date is <t:${Math.floor(firstDate / 1000)}:f>.`,
      },
    });
    const yes = dmAction(confirmed.data, 'Yes');
    const maybe = dmAction(messages[3], 'Maybe');
    const membership = async () =>
      (
        await attendee.auth.query(api.events.queries.getEventAttendeesData, {
          eventId,
        })
      ).userMembership;
    const response = await interact(yes, undefined, '600');
    expect(response).toMatchObject({
      type: 4,
      data: { flags: 64, content: 'Your RSVP was saved as **Yes**.' },
    });
    expect((await membership())?.rsvpStatus).toBe('YES');
    await interact(maybe);
    expect(await interact(yes, undefined, '600')).toEqual(response);
    expect((await membership())?.rsvpStatus).toBe('MAYBE');

    await owner.auth.mutation(api.events.mutations.removeMember, {
      membershipId,
    });
    expect(await interact(vote)).toMatchObject({
      type: 4,
      data: {
        flags: 64,
        content: 'You no longer have access to this event in Groupi.',
        components: [],
      },
    });
    expect(await interact(yes, undefined, '600')).toMatchObject({
      type: 4,
      data: {
        flags: 64,
        content:
          'This RSVP is unavailable. Open the event in Groupi to check your access.',
        components: [],
      },
    });
  } finally {
    vi.useRealTimers();
  }
});

it('rechecks accepted Group guest access before delivering a queued Discord DM', async () => {
  const { t, owner, attendee, eventId, membershipId, firstDate } =
    await setupEventDelivery();
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Guest notifications',
  });
  const now = Date.now();
  const { inviteId, notificationId, generation } = await t.run(async ctx => {
    await ctx.db.patch(eventId, {
      category: 'GROUP',
      groupId,
      allowExternalGuests: true,
      chosenDateTime: firstDate,
    });
    const inviteId = await ctx.db.insert('groupEventGuestInvites', {
      eventId,
      recipientEmail: attendee.user.email,
      recipientPersonId: attendee.personId,
      token: 'accepted-discord-guest',
      acceptedMembershipId: membershipId,
      acceptedAt: now - 2000,
      expiresAt: now - 1000,
      createdAt: now - 3000,
      updatedAt: now - 2000,
      policyEpoch: 0,
    });
    await ctx.db.patch(membershipId, { groupGuestInviteId: inviteId });
    const notificationId = await ctx.db.insert('notifications', {
      personId: attendee.personId,
      eventId,
      type: 'DATE_CHOSEN',
      datetime: firstDate,
      read: false,
    });
    const settings = await ctx.db
      .query('personSettings')
      .withIndex('by_person', q => q.eq('personId', attendee.personId))
      .unique();
    const method = await ctx.db
      .query('notificationMethods')
      .withIndex('by_settings_type', q =>
        q.eq('settingsId', settings!._id).eq('type', 'DISCORD_DM')
      )
      .unique();
    return {
      inviteId,
      notificationId,
      generation: method!.discordDm!.generation,
    };
  });
  const resolveDelivery = () =>
    t.query(internal.notifications.discordDm.resolveDelivery, {
      notificationId,
      generation,
      now: Date.now(),
    });
  await expect(resolveDelivery()).resolves.toMatchObject({
    channelId: '987654321987654321',
  });
  await t.run(ctx => ctx.db.patch(inviteId, { revokedAt: Date.now() }));
  await expect(resolveDelivery()).resolves.toBeNull();
});
