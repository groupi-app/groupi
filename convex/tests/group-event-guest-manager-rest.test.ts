import { afterEach, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});
async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'manager-rest-owner');
  const outsider = await createAuthAccount(t, 'manager-rest-outsider');
  async function keyFor(account: typeof owner, name: string) {
    const key = `grp_manager_${name}`;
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
          permissions: JSON.stringify({ invites: ['read', 'write'] }),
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
    name: 'Private named invitations',
  });
  const { eventId } = await t.mutation(internal.groupEvents.creation.create, {
    personId: owner.personId,
    userId: owner.user._id,
    groupId,
    event: { title: 'Private plans' },
  });
  await t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
    personId: owner.personId,
    eventId,
    enabled: true,
  });
  const base = `/api/v2/invites/group-events/${eventId}`;
  const request = (
    key: string,
    path = '',
    method = 'GET',
    body?: unknown,
    operationId = 'manager-operation'
  ) =>
    t.fetch(base + path, {
      method,
      headers: {
        'x-api-key': key,
        'content-type': 'application/json',
        'idempotency-key': operationId,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { t, owner, outsider, ownerKey, outsiderKey, eventId, request };
}
it('crosses real HTTP with idempotent named delivery, token-free pages, retry and exact revocation', async () => {
  const { t, ownerKey, outsiderKey, request } = await fixture();
  expect((await request(outsiderKey.key)).status).toBe(403);
  expect(
    (
      await request(outsiderKey.key, '', 'POST', {
        email: 'recipient@example.com',
      })
    ).status
  ).toBe(403);
  const sent = await request(ownerKey.key, '', 'POST', {
    email: 'recipient@example.com',
  });
  expect(sent.status, await sent.clone().text()).toBe(200);
  const { inviteId } = (await sent.json()) as {
    inviteId: Id<'groupEventGuestInvites'>;
  };
  expect(
    await (
      await request(ownerKey.key, '', 'POST', {
        email: 'recipient@example.com',
      })
    ).json()
  ).toEqual({ inviteId });
  expect(
    (
      await request(ownerKey.key, '', 'POST', {
        email: 'different@example.com',
      })
    ).status
  ).toBe(409);
  const jobs = await t.run(ctx =>
    ctx.db.system.query('_scheduled_functions').collect()
  );
  expect(
    jobs.filter(job => job.name.includes('sendGroupGuestInvite'))
  ).toHaveLength(1);
  const claim = await t.mutation(
    internal.invites.groupGuestManagement.claimDelivery,
    { inviteId }
  );
  expect(claim).toMatchObject({ email: 'recipient@example.com', attempt: 1 });
  await t.mutation(internal.invites.groupGuestManagement.finishDelivery, {
    inviteId,
    attempt: 1,
    delivered: false,
  });
  expect(
    (await request(ownerKey.key, `/${inviteId}/retry`, 'POST')).status
  ).toBe(200);
  const next = await t.mutation(
    internal.invites.groupGuestManagement.claimDelivery,
    { inviteId }
  );
  expect(next?.attempt).toBe(2);
  await t.mutation(internal.invites.groupGuestManagement.finishDelivery, {
    inviteId,
    attempt: 2,
    delivered: true,
  });
  await request(
    ownerKey.key,
    '',
    'POST',
    { email: 'second@example.com' },
    'second'
  );
  const first = await (await request(ownerKey.key, '?limit=1')).json();
  expect(first.page).toHaveLength(1);
  expect(first.page[0]).not.toHaveProperty('token');
  expect(first.isDone).toBe(false);
  const second = await (
    await request(
      ownerKey.key,
      `?limit=1&cursor=${encodeURIComponent(first.continueCursor)}`
    )
  ).json();
  expect(second.page).toHaveLength(1);
  expect(second.page[0]).not.toHaveProperty('token');
  expect(second.page[0].inviteId).not.toBe(first.page[0].inviteId);
  expect((await request(ownerKey.key, `/${inviteId}`, 'DELETE')).status).toBe(
    200
  );
  expect(
    await (await request(ownerKey.key, `/${inviteId}`, 'DELETE')).json()
  ).toEqual({ revoked: true });
  expect(
    (await request(ownerKey.key, `/${inviteId}/retry`, 'POST')).status
  ).toBe(409);
});
it('rechecks current credential, scope and manager actor in every transaction and excludes scoped credentials', async () => {
  const { t, owner, outsider, ownerKey, eventId, request } = await fixture();
  const args = {
    personId: owner.personId,
    userId: owner.user._id,
    credentialId: ownerKey.id,
    eventId,
  };
  for (const principalKind of ['user', 'integration'] as const) {
    const bounded = await owner.auth.mutation(
      api.authorization.mutations.issue,
      {
        name: `Not guest consent ${principalKind}`,
        principalKind,
        actions: ['events.read', 'events.update'],
        selector: { kind: 'selected', eventIds: [eventId] },
      }
    );
    expect((await request(bounded.key)).status).toBe(403);
    expect(
      (
        await request(bounded.key, '', 'POST', {
          email: 'recipient@example.com',
        })
      ).status
    ).toBe(403);
  }
  await t.mutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'apikey',
      where: [{ field: '_id', operator: 'eq', value: ownerKey.id }],
      update: { permissions: JSON.stringify({ invites: ['read'] }) },
    },
  });
  expect((await request(ownerKey.key)).status).toBe(200);
  await expect(
    t.mutation(internal.invites.groupGuestRest.send, {
      ...args,
      email: 'recipient@example.com',
      operationId: 'stale',
    })
  ).rejects.toThrow('write scope');
  await expect(
    t.mutation(internal.invites.groupGuestRest.list, {
      ...args,
      userId: outsider.user._id,
      limit: 20,
      cursor: null,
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
    t.mutation(internal.invites.groupGuestRest.list, {
      ...args,
      limit: 20,
      cursor: null,
    })
  ).rejects.toThrow('credential');
});
