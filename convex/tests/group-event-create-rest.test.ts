import { afterEach, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';
import {
  setup,
  authorize,
  token,
  exchange,
} from './delegated-protocol.helpers';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'group-rest-owner');
  const member = await createAuthAccount(t, 'group-rest-member');
  const rawKey = 'grp_group_event_create_key';
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(rawKey)
  );
  const credential = await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: 'apikey',
      data: {
        userId: member.user._id,
        key: btoa(String.fromCharCode(...new Uint8Array(hash)))
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, ''),
        enabled: true,
        permissions: JSON.stringify({ events: ['write'] }),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    },
  });
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Readers',
  });
  const invitation = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId, inviteePersonId: member.personId }
  );
  await member.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invitation.inviteId,
  });
  await owner.auth.mutation(api.groupEvents.mutations.setCreationPolicy, {
    groupId,
    policy: 'MEMBERS',
  });
  const request = (
    body: unknown,
    requestId = `${Date.now()}.${crypto.randomUUID()}`
  ) =>
    t.fetch('/api/v2/events', {
      method: 'POST',
      headers: {
        'x-api-key': rawKey,
        'content-type': 'application/json',
        'Idempotency-Key': requestId,
      },
      body: JSON.stringify(body),
    });
  return { t, owner, member, rawKey, credential, groupId, request };
}

it('creates Group Events through authenticated HTTP and safely replays only under current Group authority', async () => {
  const { t, owner, member, groupId, request } = await fixture();
  const id = `${Date.now()}.${crypto.randomUUID()}`;
  const body = { title: 'Community plans', category: 'GROUP', groupId };
  const response = await request(body, id);
  expect(response.status, await response.clone().text()).toBe(201);
  const created = await response.json();
  const replayed = await request(body, id);
  expect(replayed.status, await replayed.clone().text()).toBe(201);
  expect(await replayed.json()).toEqual(created);
  expect(await t.run(ctx => ctx.db.get(created.eventId))).toMatchObject({
    category: 'GROUP',
    groupId,
    visibility: 'PRIVATE',
    admissionPolicy: 'DIRECT',
    allowExternalGuests: false,
  });
  expect(await t.run(ctx => ctx.db.get(created.membershipId))).toMatchObject({
    personId: member.personId,
    role: 'ORGANIZER',
    rsvpStatus: 'PENDING',
  });
  expect(await t.run(ctx => ctx.db.query('events').collect())).toHaveLength(1);
  await owner.auth.mutation(api.groupEvents.mutations.setCreationPolicy, {
    groupId,
    policy: 'MANAGERS',
  });
  const denied = await request(body, id);
  expect(denied.status).toBe(403);
  expect(await denied.json()).not.toHaveProperty('eventId');
  await owner.auth.mutation(api.groupEvents.mutations.setCreationPolicy, {
    groupId,
    policy: 'MEMBERS',
  });
  await member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId,
  });
  const departedReplay = await request(body, id);
  expect(departedReplay.status).toBe(403);
  expect(await departedReplay.json()).not.toHaveProperty('eventId');
});

it('revalidates live legacy write scope in the authoritative Group creation transaction', async () => {
  const { t, member, groupId, credential } = await fixture();
  const input = {
    personId: member.personId,
    userId: member.user._id,
    credentialId: credential._id,
    requestId: `${Date.now()}.${crypto.randomUUID()}`,
    body: { category: 'GROUP' as const, groupId, title: 'Scoped plans' },
  };
  await t.mutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'apikey',
      where: [{ field: '_id', value: credential._id }],
      update: { permissions: JSON.stringify({ events: ['read'] }) },
    },
  });
  await expect(t.mutation(internal.events.rest.create, input)).rejects.toThrow(
    'write scope'
  );
  await t.mutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'apikey',
      where: [{ field: '_id', value: credential._id }],
      update: {
        permissions: JSON.stringify({ events: ['write'] }),
        enabled: false,
      },
    },
  });
  await expect(t.mutation(internal.events.rest.create, input)).rejects.toThrow(
    'credential'
  );
  expect(await t.run(ctx => ctx.db.query('events').collect())).toHaveLength(0);
});

it('requires explicit REST category for Group context and preserves Independent defaults and sharing', async () => {
  const { t, owner, groupId, request } = await fixture();
  for (const body of [
    { title: 'Unselected Group', groupId },
    { title: 'Missing Group', category: 'GROUP' },
    { title: 'Malformed Group', category: 'GROUP', groupId: 'bad-id' },
  ])
    expect((await request(body)).status).toBe(400);
  const ordinary = await request({ title: 'Independent default' });
  expect(ordinary.status).toBe(201);
  const defaultResult = await ordinary.json();
  expect(
    (await t.run(ctx => ctx.db.get(defaultResult.eventId)))?.category
  ).toBeUndefined();
  expect(
    (await t.run(ctx => ctx.db.get(defaultResult.membershipId)))?.rsvpStatus
  ).toBe('YES');
  await owner.auth.mutation(
    api.groupEventAudiences.mutations.configureGroupEventSharing,
    { groupId, policy: 'MEMBERS' }
  );
  const shared = await request({
    title: 'Independent audience',
    category: 'INDEPENDENT',
    groupId,
  });
  expect(shared.status, await shared.clone().text()).toBe(201);
  const created = await shared.json();
  expect(
    (await t.run(ctx => ctx.db.get(created.eventId)))?.category
  ).toBeUndefined();
  expect(
    await t.run(ctx =>
      ctx.db
        .query('groupEventAudiences')
        .withIndex('by_eventId', q => q.eq('eventId', created.eventId))
        .collect()
    )
  ).toHaveLength(1);
});

it('keeps selected-Event bounded keys and selected-Group delegated consent unable to create Events', async () => {
  const f = await setup();
  const groupId = await f.owner.auth.mutation(
    api.groups.mutations.createGroup,
    { name: 'Scoped community' }
  );
  const named = await f.owner.auth.mutation(api.authorization.mutations.issue, {
    name: 'Existing plans',
    principalKind: 'user',
    actions: ['events.read', 'events.update'],
    selector: { kind: 'selected', eventIds: [f.event.eventId] },
  });
  const approval = await authorize(f, {
    scopes: 'openid groups.events.read',
    actions: ['groups.events.read'],
    selector: { kind: 'selected-group', groupId },
    background: false,
  });
  const tokens = await (
    await token(f.t, exchange(f.appId, approval.code))
  ).json();
  for (const header of [
    { 'x-api-key': named.key },
    { Authorization: `Bearer ${tokens.access_token}` },
  ]) {
    const response = await f.t.fetch('/api/v2/events', {
      method: 'POST',
      headers: { ...header, 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Outside consent',
        category: 'GROUP',
        groupId,
      }),
    });
    expect(response.status).toBe(403);
  }
  expect(await f.t.run(ctx => ctx.db.query('events').collect())).toHaveLength(
    1
  );
});
