import { afterEach, expect, it, vi } from 'vitest';
import { api, components, internal } from '../../../convex/_generated/api';
import {
  createAuthAccount,
  registerBetterAuth,
} from '../../../convex/tests/auth.helpers';
import { createTestInstance } from '../../../convex/tests/test_helpers';
import { Groupi } from '../src/index.js';

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('uses explicit recipient-bound SDK methods while keeping generic preview and Event read scope separate', async () => {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'sdk-guest-owner');
  const recipient = await createAuthAccount(t, 'sdk-guest-recipient');
  const key = 'grp_sdk_invites_only';
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(key)
  );
  await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: 'apikey',
      data: {
        userId: recipient.user._id,
        key: Buffer.from(hash).toString('base64url'),
        enabled: true,
        permissions: JSON.stringify({ invites: ['read', 'write'] }),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    },
  });
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'SDK private Group',
  });
  const event = await t.mutation(internal.groupEvents.creation.create, {
    personId: owner.personId,
    userId: owner.user._id,
    groupId,
    event: { title: 'SDK guest plans' },
  });
  await t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
    eventId: event.eventId,
    personId: owner.personId,
    enabled: true,
  });
  const invitation = await t.mutation(
    internal.invites.groupGuestInvitations.issue,
    {
      eventId: event.eventId,
      personId: owner.personId,
      email: recipient.user.email,
      operationId: 'sdk-guest',
    }
  );
  vi.stubGlobal(
    'fetch',
    async (url: string | URL | Request, init?: RequestInit) => {
      const target = new URL(
        typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
      );
      return t.fetch(target.pathname + target.search, init);
    }
  );
  const client = new Groupi({
    instance: 'https://some.convex.site',
    credential: { type: 'apiKey', key },
    retries: 0,
  });
  const input = { path: { token: invitation.token } };
  await expect(client.inspectBearerInvitation(input)).rejects.toMatchObject({
    status: 404,
  });
  expect(await client.verifyOwnGroupEventGuestInvitation(input)).toMatchObject({
    state: 'READY',
    event: { eventId: event.eventId, title: 'SDK guest plans' },
  });
  const accepted = await client.acceptOwnGroupEventGuestInvitation(input);
  expect(accepted).toMatchObject({
    eventId: event.eventId,
    role: 'ATTENDEE',
    rsvpStatus: 'PENDING',
  });
  expect(await client.acceptOwnGroupEventGuestInvitation(input)).toEqual(
    accepted
  );
  await expect(
    client.getEvent({ path: { eventId: event.eventId } })
  ).rejects.toMatchObject({ status: 403 });
  const managerKey = 'grp_sdk_guest_manager';
  const managerHash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(managerKey)
  );
  await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: 'apikey',
      data: {
        userId: owner.user._id,
        key: Buffer.from(managerHash).toString('base64url'),
        enabled: true,
        permissions: JSON.stringify({ invites: ['read', 'write'] }),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    },
  });
  const managerClient = new Groupi({
    instance: 'https://some.convex.site',
    credential: { type: 'apiKey', key: managerKey },
    retries: 0,
  });
  const send = {
    path: { eventId: event.eventId },
    body: { email: 'sdk-new-guest@example.com' },
  };
  const delivery = await managerClient.sendGroupEventGuestInvitation(send, {
    idempotencyKey: 'sdk-guest-manager',
  });
  expect(
    await managerClient.sendGroupEventGuestInvitation(send, {
      idempotencyKey: 'sdk-guest-manager',
    })
  ).toEqual(delivery);
  const page = await managerClient.listGroupEventGuestInvitations({
    path: { eventId: event.eventId },
    query: { limit: 20 },
  });
  expect(
    page.page.find(row => row.inviteId === delivery.inviteId)
  ).toMatchObject({ email: 'sdk-new-guest@example.com', delivery: 'QUEUED' });
  expect(JSON.stringify(page)).not.toContain('token');
  const target = {
    path: { eventId: event.eventId, inviteId: delivery.inviteId },
  };
  expect(await managerClient.retryGroupEventGuestInvitation(target)).toEqual({
    requested: true,
  });
  expect(await managerClient.revokeGroupEventGuestInvitation(target)).toEqual({
    revoked: true,
  });
});
