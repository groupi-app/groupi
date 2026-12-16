import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

const runId = 'notification-journey';
const siteUrl = 'https://groupi.example.invalid';
const capture = internal.deliveryCapture;
const outbound = vi.fn<typeof fetch>(async () => {
  throw new Error('Unexpected provider request');
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('GROUPI_TEST_RUN_ID', runId);
  vi.stubEnv('GROUPI_TEST_RUN_EXPIRES_AT', String(Date.now() + 7_200_000));
  vi.stubEnv('GROUPI_TEST_DELIVERY_MODE', 'capture');
  vi.stubEnv('SITE_URL', siteUrl);
  outbound.mockClear();
  vi.stubGlobal('fetch', outbound);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  expect(outbound).not.toHaveBeenCalled();
});

async function createEvent() {
  const t = createTestInstance();
  registerBetterAuth(t);
  const organizer = await createAuthAccount(t, 'synthetic-organizer');
  const guest = await createAuthAccount(t, 'synthetic-guest');
  const { eventId } = await organizer.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Synthetic Picnic' }
  );
  const captures = (id = runId) =>
    t.query(capture.queries.list, {
      runId: id,
      paginationOpts: { numItems: 20, cursor: null },
    });
  return { t, organizer, guest, eventId, captures };
}

it('sends a pending Event email invitation once through the scheduler', async () => {
  const { t, organizer, guest, eventId, captures } = await createEvent();
  const email = 'picnic-guest@example.invalid';
  const send = api.invites.mutations.sendPendingEmailInvites;
  await organizer.auth.mutation(api.invites.mutations.createEmailInvites, {
    eventId,
    invites: [{ email, recipientName: 'Picnic Guest' }],
    customMessage: 'Bring a blanket.',
  });
  await expect(guest.auth.mutation(send, { eventId })).rejects.toThrow();
  expect((await captures()).page).toHaveLength(0);

  await expect(organizer.auth.mutation(send, { eventId })).resolves.toEqual({
    sentCount: 1,
  });
  await expect(organizer.auth.mutation(send, { eventId })).resolves.toEqual({
    sentCount: 0,
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const { page } = await captures();
  expect(page).toEqual([
    expect.objectContaining({ channel: 'email', recipient: email }),
  ]);
  const { html, subject } = JSON.parse(page[0].message);
  expect(subject).toBe("You're invited to Synthetic Picnic");
  expect(html).toContain('Picnic Guest');
  expect(html).toContain('Bring a blanket.');
  const invite = html.match(/href="([^"]+\/invite\/[^"]+)"/)?.[1];
  expect(invite).toBeDefined();
  const url = new URL(invite!);
  expect(url.origin).toBe(siteUrl);
  const token = url.pathname.split('/').at(-1)!;
  await expect(
    t.query(api.invites.queries.getInviteByToken, { token })
  ).resolves.toMatchObject({ event: { title: 'Synthetic Picnic' } });

  await expect(captures('another-run')).rejects.toThrow(
    'Delivery run ownership could not be established'
  );
  await expect(
    t.mutation(capture.mutations.retire, { runId })
  ).resolves.toEqual({
    removed: 1,
    complete: true,
  });
  await expect(
    t.mutation(capture.mutations.retire, { runId })
  ).resolves.toEqual({
    removed: 0,
    complete: true,
  });
  await expect(captures()).rejects.toThrow('Delivery run has retired');
});

it('delivers a confirmed Event date to opted-in channels and retries only the failed push', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('EXPO_ALLOWED_PROJECT_IDS', 'synthetic-project');
  vi.stubEnv('EXPO_ALLOWED_APP_IDS', 'gg.groupi.mobile');
  const pushToken = 'ExpoPushToken[synthetic-picnic]';
  vi.stubEnv('GROUPI_TEST_PUSH_FAIL_FIRST_TOKEN', pushToken);
  const webhook = 'https://sink.example.invalid/picnic';
  const disabledWebhook = 'https://sink.example.invalid/disabled';
  const accountId = '123456789123456789';
  const { t, organizer, guest, eventId, captures } = await createEvent();
  const { invite } = await organizer.auth.mutation(
    api.invites.mutations.createInvite,
    { eventId }
  );
  await guest.auth.mutation(api.invites.mutations.acceptInvite, {
    token: invite.token,
  });
  await guest.auth.mutation(api.settings.mutations.saveNotificationSettings, {
    notificationMethods: [webhook, disabledWebhook].map(value => ({
      type: 'WEBHOOK' as const,
      enabled: true,
      value,
      notifications: [
        {
          notificationType: 'DATE_CHOSEN' as const,
          enabled: value === webhook,
        },
      ],
    })),
  });
  await guest.auth.mutation(api.pushNotifications.mutations.registerDevice, {
    token: pushToken,
    deviceId: 'synthetic-picnic-device',
    platform: 'ios',
    projectId: 'synthetic-project',
    appId: 'gg.groupi.mobile',
  });
  const account = await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: 'account',
      data: {
        userId: guest.user._id,
        providerId: 'discord',
        accountId,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    },
  });
  await expect(
    guest.auth.action(api.notifications.discordDm.testDelivery, {
      linkedAccountId: account._id,
      types: ['DATE_CHOSEN', 'DATE_CHANGED'],
    })
  ).resolves.toEqual({ success: true });
  const baseline = (await captures()).page;
  expect(baseline).toEqual([
    expect.objectContaining({ channel: 'discord', recipient: accountId }),
  ]);

  const eventUrl = `${siteUrl}/event/${eventId}`;
  const date = {
    eventId,
    chosenDateTime: Date.now() + 86_400_000,
    selectionSource: 'MANUAL' as const,
  };
  const choose = api.events.mutations.chooseEventDate;
  await expect(guest.auth.mutation(choose, date)).rejects.toThrow();
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await captures()).page).toEqual(baseline);

  await organizer.auth.mutation(choose, date);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const deliveries = (await captures()).page.filter(
    row => row._id !== baseline[0]._id
  );
  expect(deliveries).toHaveLength(4);

  const discord = deliveries.filter(row => row.channel === 'discord');
  expect(discord.map(row => row.recipient)).toEqual([accountId]);
  expect(JSON.parse(discord[0].message)).toMatchObject({
    content: expect.stringMatching(/Synthetic Picnic.*has a confirmed date/),
    allowed_mentions: { parse: [] },
    enforce_nonce: true,
  });
  expect(JSON.parse(discord[0].message).content).toContain(eventUrl);

  const webhooks = deliveries.filter(row => row.channel === 'webhook');
  expect(webhooks.map(row => row.recipient)).toEqual([webhook]);
  expect(JSON.parse(webhooks[0].message)).toMatchObject({
    type: 'DATE_CHOSEN',
    eventTitle: 'Synthetic Picnic',
    url: eventUrl,
    source: 'groupi',
  });

  const pushes = deliveries.filter(row => row.channel === 'push');
  expect(pushes.map(row => row.recipient)).toEqual([pushToken, pushToken]);
  expect(pushes.map(row => row.fail)).toEqual([true, false]);
  expect(JSON.parse(pushes[0].message)).toEqual(JSON.parse(pushes[1].message));
  expect(JSON.parse(pushes[0].message)).toMatchObject({
    body: expect.stringContaining('Synthetic Picnic'),
    data: { destination: 'event', eventId },
  });

  await t.mutation(components.betterAuth.adapter.deleteOne, {
    input: {
      model: 'account',
      where: [{ field: '_id', operator: 'eq', value: account._id }],
    },
  });
  await organizer.auth.mutation(choose, {
    ...date,
    chosenDateTime: date.chosenDateTime + 86_400_000,
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const afterUnlink = (await captures()).page;
  expect(afterUnlink.filter(row => row.channel === 'discord')).toHaveLength(2);
  expect(afterUnlink.length).toBeGreaterThan(
    deliveries.length + baseline.length
  );

  await guest.auth.mutation(api.presence.setStatus, {
    status: 'DO_NOT_DISTURB',
  });
  await organizer.auth.mutation(choose, {
    ...date,
    chosenDateTime: date.chosenDateTime + 2 * 86_400_000,
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await captures()).page).toEqual(afterUnlink);

  await expect(
    t.mutation(capture.mutations.retire, { runId })
  ).resolves.toEqual({
    removed: afterUnlink.length,
    complete: true,
  });
});
