import { afterEach, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});
it('checks live events write permission and organizer authority and requires destructive confirmation', async () => {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'policy-api-owner');
  const outsider = await createAuthAccount(t, 'policy-api-outsider');
  async function keyFor(account: typeof owner, name: string) {
    const key = `grp_policy_${name}`;
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(key)
    );
    const record = await t.mutation(components.betterAuth.adapter.create, {
      input: {
        model: 'apikey',
        data: {
          userId: account.user._id,
          key: Buffer.from(digest).toString('base64url'),
          enabled: true,
          permissions: JSON.stringify({ events: ['read', 'write'] }),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
    });
    return { key, id: record._id };
  }
  const ownerKey = await keyFor(owner, 'owner');
  const outsiderKey = await keyFor(outsider, 'outsider');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Policy API Group',
  });
  const { eventId } = await t.mutation(internal.groupEvents.creation.create, {
    personId: owner.personId,
    userId: owner.user._id,
    groupId,
    event: { title: 'Policy plans' },
  });
  const put = (key: string, body: unknown) =>
    t.fetch(`/api/v2/events/${eventId}/group-guest-policy`, {
      method: 'PUT',
      headers: { 'x-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  expect((await put(outsiderKey.key, { enabled: true })).status).toBe(403);
  const enabled = await put(ownerKey.key, { enabled: true });
  expect(enabled.status, await enabled.clone().text()).toBe(200);
  expect(await enabled.json()).toEqual({ enabled: true, epoch: 1 });
  const repeat = await put(ownerKey.key, { enabled: true });
  expect(await repeat.json()).toEqual({ enabled: true, epoch: 1 });
  expect((await put(ownerKey.key, { enabled: false })).status).toBe(409);
  expect(
    await (
      await put(ownerKey.key, { enabled: false, confirmGuestRemoval: true })
    ).json()
  ).toEqual({ enabled: false, epoch: 2 });
  for (const principalKind of ['user', 'integration'] as const) {
    const bounded = await owner.auth.mutation(
      api.authorization.mutations.issue,
      {
        name: `No policy ${principalKind}`,
        principalKind,
        actions: ['events.update'],
        selector: { kind: 'selected', eventIds: [eventId] },
      }
    );
    expect((await put(bounded.key, { enabled: true })).status).toBe(403);
  }
  await t.mutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'apikey',
      where: [{ field: '_id', operator: 'eq', value: ownerKey.id }],
      update: { permissions: JSON.stringify({ events: ['read'] }) },
    },
  });
  await expect(
    t.mutation(internal.invites.groupGuestRest.setPolicy, {
      personId: owner.personId,
      userId: owner.user._id,
      credentialId: ownerKey.id,
      eventId,
      enabled: true,
    })
  ).rejects.toThrow('write scope');
  await expect(
    t.mutation(internal.invites.groupGuestRest.setPolicy, {
      personId: owner.personId,
      userId: outsider.user._id,
      credentialId: ownerKey.id,
      eventId,
      enabled: true,
    })
  ).rejects.toThrow('identity');
  await t.mutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'apikey',
      where: [{ field: '_id', operator: 'eq', value: ownerKey.id }],
      update: { enabled: false },
    },
  });
  await expect(
    t.mutation(internal.invites.groupGuestRest.setPolicy, {
      personId: owner.personId,
      userId: owner.user._id,
      credentialId: ownerKey.id,
      eventId,
      enabled: true,
    })
  ).rejects.toThrow('credential');
});
