import { afterEach, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { fetchGuildPages } from '../discord/cli';
import { setup } from './delegated-protocol.helpers';

const runId = 'synthetic-deliveries';
const expiresAt = Date.now() + 2 * 60 * 60_000;
const capture = internal.deliveryCapture;
const token = 'ExpoPushToken[synthetic-delivery]';
const webhook = 'https://sink.example.invalid/trigger';

function configure() {
  vi.stubEnv('GROUPI_TEST_RUN_ID', runId);
  vi.stubEnv('GROUPI_TEST_RUN_EXPIRES_AT', String(expiresAt));
  vi.stubEnv('GROUPI_TEST_DELIVERY_MODE', 'capture');
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('rejects incomplete, contaminated and wrong-run isolation proofs', async () => {
  const { t } = await setup();
  vi.stubEnv('GROUPI_TEST_RUN_ID', runId);
  await expect(t.query(capture.queries.proof, { runId })).rejects.toThrow(
    'Isolated delivery configuration unavailable'
  );
  configure();
  vi.stubEnv('RESEND_API_KEY', 'simulated-credential');
  await expect(t.query(capture.queries.proof, { runId })).rejects.toThrow(
    'Isolated delivery configuration unavailable'
  );
  vi.stubEnv('RESEND_API_KEY', undefined);
  await expect(
    t.query(capture.queries.proof, { runId: 'other-run' })
  ).rejects.toThrow('Delivery run ownership could not be established');
  expect(await t.query(capture.queries.proof, { runId })).toEqual({
    runId,
    expiresAt,
    channels: ['email', 'push', 'discord', 'webhook'],
  });
});

it('captures direct and scheduled deliveries, including a failed push and successful retry, with zero provider requests', async () => {
  configure();
  vi.useFakeTimers();
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('EXPO_ALLOWED_PROJECT_IDS', 'project-a');
  vi.stubEnv('EXPO_ALLOWED_APP_IDS', 'gg.groupi.mobile');
  vi.stubEnv('GROUPI_TEST_PUSH_FAIL_FIRST_TOKEN', token);
  const outbound = vi.fn<typeof fetch>(async () => {
    throw new Error('Unexpected provider request');
  });
  vi.stubGlobal('fetch', outbound);
  const { t, owner } = await setup();
  await t.action(internal.notifications.actions.sendExternalNotifications, {
    emails: [
      {
        to: 'recipient@example.invalid',
        subject: 'Synthetic event',
        html: '<p>Invitation</p>',
      },
    ],
    webhooks: [],
  });
  await t.run(async ctx => {
    await ctx.scheduler.runAfter(
      10,
      internal.addons.automations.internalActions.sendWebhook,
      {
        url: webhook,
        payload: '{"test":true}',
        headers: { Authorization: 'not-for-capture' },
      }
    );
  });
  const accountId = '123456789123456789';
  await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: 'account',
      data: {
        userId: owner.user._id,
        providerId: 'discord',
        accountId,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    },
  });
  const { accounts } = await owner.auth.query(
    api.notifications.discordDm.getSettings,
    {}
  );
  expect(
    await owner.auth.action(api.notifications.discordDm.testDelivery, {
      linkedAccountId: accounts[0].id,
      types: ['DATE_CHOSEN'],
    })
  ).toEqual({ success: true });

  const registration = await owner.auth.mutation(
    api.pushNotifications.mutations.registerDevice,
    {
      token,
      deviceId: 'synthetic-device',
      platform: 'ios',
      projectId: 'project-a',
      appId: 'gg.groupi.mobile',
    }
  );
  const deliveryId = await t.run(async ctx => {
    const notificationId = await ctx.db.insert('notifications', {
      personId: owner.personId,
      type: 'EVENT_EDITED',
      read: false,
    });
    return ctx.db.insert('pushDeliveries', {
      notificationId,
      pushTokenId: registration.id,
      title: 'Event updated',
      body: 'Synthetic update',
      destination: 'notifications',
      status: 'PENDING',
      attempts: 0,
      receiptCheckAttempts: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  });
  expect(
    await t.action(internal.pushNotifications.actions.sendPushNotifications, {
      deliveryIds: [deliveryId],
    })
  ).toEqual({ sent: 0, failed: 0, retrying: 1 });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const read = (id: string) =>
    t.query(capture.queries.list, {
      runId: id,
      paginationOpts: { numItems: 20, cursor: null },
    });
  const { page } = await read(runId);
  expect(page).toHaveLength(5);
  expect(page).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        channel: 'email',
        recipient: 'recipient@example.invalid',
        message: expect.stringContaining('<p>Invitation</p>'),
      }),
      expect.objectContaining({
        channel: 'discord',
        recipient: accountId,
        message: expect.stringContaining('This is a test message from Groupi.'),
      }),
      expect.objectContaining({
        channel: 'webhook',
        recipient: webhook,
        message: '{"test":true}',
      }),
      expect.objectContaining({
        channel: 'push',
        recipient: token,
        fail: true,
        message: expect.stringContaining('Synthetic update'),
      }),
      expect.objectContaining({
        channel: 'push',
        recipient: token,
        fail: false,
        message: expect.stringContaining('Synthetic update'),
      }),
    ])
  );
  expect(outbound).not.toHaveBeenCalled();
  await expect(read('other-run')).rejects.toThrow(
    'Delivery run ownership could not be established'
  );
  expect(await t.mutation(capture.mutations.retire, { runId })).toEqual({
    removed: 5,
    complete: true,
  });
  expect(await t.mutation(capture.mutations.retire, { runId })).toEqual({
    removed: 0,
    complete: true,
  });
  await expect(read(runId)).rejects.toThrow('Delivery run has retired');
  await expect(
    t.action(internal.notifications.actions.sendExternalNotifications, {
      emails: [],
      webhooks: [{ url: webhook, payload: '{"late":true}' }],
    })
  ).rejects.toThrow('Delivery run has retired');
  expect(outbound).not.toHaveBeenCalled();
});

it('blocks outbound delivery on a disposable backend missing all capture settings', async () => {
  vi.stubEnv('GROUPI_DISPOSABLE_PREVIEW', 'true');
  const { t } = await setup();
  const outbound = vi.fn<typeof fetch>(
    async () => new Response(null, { status: 204 })
  );
  vi.stubGlobal('fetch', outbound);
  await expect(
    t.action(internal.addons.automations.internalActions.sendWebhook, {
      url: webhook,
      payload: '{"test":true}',
    })
  ).rejects.toThrow('Delivery run ownership could not be established');
  expect(outbound).not.toHaveBeenCalled();
});

it('selects the normal webhook provider when no capture configuration is set', async () => {
  const { t } = await setup();
  const outbound = vi.fn<typeof fetch>(
    async () => new Response(null, { status: 204 })
  );
  vi.stubGlobal('fetch', outbound);
  expect(
    await t.action(internal.addons.automations.internalActions.sendWebhook, {
      url: webhook,
      payload: '{"test":true}',
    })
  ).toEqual({ status: 204, ok: true });
  expect(outbound).toHaveBeenCalledExactlyOnceWith(
    webhook,
    expect.objectContaining({
      method: 'POST',
      body: '{"test":true}',
    })
  );
});

it('blocks the direct Discord guild provider in an isolated or expired run', async () => {
  const outbound = vi.fn<typeof fetch>(
    async () => Response.json([{ id: 'synthetic-guild', name: 'Synthetic' }])
  );
  vi.stubGlobal('fetch', outbound);
  configure();
  await expect(fetchGuildPages('Bearer synthetic')).rejects.toThrow(
    'Discord unavailable in isolated runs'
  );
  vi.stubEnv('GROUPI_TEST_RUN_EXPIRES_AT', String(Date.now() - 1));
  await expect(fetchGuildPages('Bearer synthetic')).rejects.toThrow(
    'Isolated delivery configuration unavailable'
  );
  expect(outbound).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
  await expect(fetchGuildPages('Bearer synthetic')).resolves.toEqual([
    { id: 'synthetic-guild', name: 'Synthetic' },
  ]);
  expect(outbound).toHaveBeenCalledOnce();
});
