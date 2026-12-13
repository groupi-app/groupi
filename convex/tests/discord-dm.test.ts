import { afterEach, expect, it, vi } from 'vitest';
import { api, components } from '../_generated/api';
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
  const dateOption = await t.run(async ctx => {
    await ctx.db.insert('memberships', {
      eventId: event.eventId,
      personId: attendee.personId,
      role: 'ATTENDEE',
      rsvpStatus: 'PENDING',
    });
    return ctx.db.insert('potentialDateTimes', {
      eventId: event.eventId,
      dateTime: firstDate,
    });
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
