import { afterEach, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { createApiV2App } from '../api/v2';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';
import {
  setup,
  authorize,
  token,
  exchange,
} from './delegated-protocol.helpers';

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  async function actor(name: string) {
    const account = await createAuthAccount(t, name);
    const key = `grp_guest_api_${name}`;
    const hash = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(key)
    );
    const record = await t.mutation(components.betterAuth.adapter.create, {
      input: {
        model: 'apikey',
        data: {
          userId: account.user._id,
          key: btoa(String.fromCharCode(...new Uint8Array(hash)))
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, ''),
          enabled: true,
          permissions: JSON.stringify({ invites: ['read', 'write'] }),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
    });
    return {
      ...account,
      key,
      credentialId: record._id,
      request: (path: string, method = 'POST') =>
        t.fetch(`/api/v2${path}`, { method, headers: { 'x-api-key': key } }),
    };
  }
  const owner = await actor('guest-rest-owner');
  const outsider = await actor('guest-rest-outsider');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Private guest community',
  });
  const event = await t.mutation(internal.groupEvents.creation.create, {
    personId: owner.personId,
    userId: owner.user._id,
    groupId,
    event: {
      title: 'Private plans',
      location: 'Private venue',
      timezone: 'UTC',
    },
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
      email: 'guest-rest-recipient@example.com',
      operationId: 'api-guest',
      expiresAt: Date.now() + 1000,
    }
  );
  const recipient = await actor('guest-rest-recipient');
  const path = `/invites/${invitation.token}/group-event`;
  return {
    t,
    owner,
    outsider,
    recipient,
    groupId,
    eventId: event.eventId,
    invitation,
    path,
  };
}

it('verifies only the named account and accepts once with Pending RSVP through authenticated HTTP', async () => {
  const f = await fixture();
  expect(
    (await f.t.fetch(`/api/v2${f.path}/verify`, { method: 'POST' })).status
  ).toBe(401);
  for (const actor of [f.owner, f.outsider]) {
    const response = await actor.request(`${f.path}/verify`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: 'UNAVAILABLE' });
  }
  const generic = await f.recipient.request(
    `/invites/${f.invitation.token}`,
    'GET'
  );
  expect(generic.status).toBe(404);
  expect(await generic.json()).not.toHaveProperty('eventTitle');
  const preview = await f.recipient.request(`${f.path}/verify`);
  expect(preview.status, await preview.clone().text()).toBe(200);
  expect(await preview.json()).toEqual({
    state: 'READY',
    event: {
      eventId: f.eventId,
      title: 'Private plans',
      description: '',
      location: 'Private venue',
      chosenDateTime: null,
      chosenEndDateTime: null,
      timezone: 'UTC',
    },
  });
  await expect(
    f.recipient.auth.query(api.events.queries.getEventHeader, {
      eventId: f.eventId,
    })
  ).rejects.toThrow();
  const accepted = await f.recipient.request(`${f.path}/accept`);
  expect(accepted.status, await accepted.clone().text()).toBe(200);
  const result = await accepted.json();
  expect(result).toMatchObject({
    eventId: f.eventId,
    role: 'ATTENDEE',
    rsvpStatus: 'PENDING',
  });
  await f.recipient.auth.mutation(api.events.mutations.updateRSVP, {
    eventId: f.eventId,
    rsvpStatus: 'YES',
  });
  vi.setSystemTime(Date.now() + 2000);
  const repeated = await f.recipient.request(`${f.path}/accept`);
  expect(repeated.status, await repeated.clone().text()).toBe(200);
  expect(await repeated.json()).toEqual({ ...result, rsvpStatus: 'YES' });
  const joined = await f.recipient.request(`${f.path}/verify`);
  expect(await joined.json()).toMatchObject({
    state: 'JOINED',
    rsvpStatus: 'YES',
  });
  expect(
    await f.t.run(ctx =>
      ctx.db
        .query('groupMemberships')
        .withIndex('by_groupId_and_personId', q =>
          q.eq('groupId', f.groupId).eq('personId', f.recipient.personId)
        )
        .unique()
    )
  ).toBeNull();
  expect(
    await f.t.run(ctx =>
      ctx.db
        .query('memberships')
        .withIndex('by_person_event', q =>
          q.eq('personId', f.recipient.personId).eq('eventId', f.eventId)
        )
        .collect()
    )
  ).toHaveLength(1);
});

it('rechecks invitation scope, key ownership and recipient identity in the mutation', async () => {
  const f = await fixture();
  const input = {
    personId: f.recipient.personId,
    userId: f.recipient.user._id,
    credentialId: f.recipient.credentialId,
    token: f.invitation.token,
  };
  await f.t.mutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'apikey',
      where: [{ field: '_id', value: f.recipient.credentialId }],
      update: { permissions: JSON.stringify({ invites: ['read'] }) },
    },
  });
  expect((await f.recipient.request(`${f.path}/verify`)).status).toBe(403);
  await expect(
    f.t.mutation(internal.invites.groupGuestRest.verify, input)
  ).rejects.toThrow('write scope');
  await expect(
    f.t.mutation(internal.invites.groupGuestRest.accept, {
      ...input,
      credentialId: f.outsider.credentialId,
    })
  ).rejects.toThrow('credential');
  const wrong = await f.outsider.request(`${f.path}/accept`);
  expect(wrong.status).toBe(403);
  expect(await wrong.json()).not.toHaveProperty('eventId');
  expect(
    await f.t.run(ctx => ctx.db.get(f.invitation.inviteId))
  ).not.toHaveProperty('recipientPersonId');
});

it('keeps scoped human, Integration and delegated actors outside the Group guest transport', async () => {
  const f = await setup();
  const groupId = await f.owner.auth.mutation(
    api.groups.mutations.createGroup,
    { name: 'Scoped guest community' }
  );
  const event = await f.t.mutation(internal.groupEvents.creation.create, {
    personId: f.owner.personId,
    userId: f.owner.user._id,
    groupId,
    event: { title: 'Scoped guest Event' },
  });
  await f.t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
    eventId: event.eventId,
    personId: f.owner.personId,
    enabled: true,
  });
  const invitation = await f.t.mutation(
    internal.invites.groupGuestInvitations.issue,
    {
      eventId: event.eventId,
      personId: f.owner.personId,
      email: f.owner.user.email,
      operationId: 'scoped-guest',
    }
  );
  const selector = { kind: 'selected' as const, eventIds: [event.eventId] };
  const headers: Record<string, string>[] = [];
  for (const principalKind of ['user', 'integration'] as const) {
    const credential = await f.owner.auth.mutation(
      api.authorization.mutations.issue,
      {
        name: `Guest ${principalKind}`,
        principalKind,
        actions: ['events.read'],
        selector,
      }
    );
    headers.push({ 'x-api-key': credential.key });
    const direct = await createApiV2App(
      undefined,
      f.owner.user._id,
      f.owner.personId,
      { kind: 'bounded', credentialId: credential.credentialId }
    ).request(`/invites/${invitation.token}/group-event/accept`, {
      method: 'POST',
    });
    expect(direct.status).toBe(403);
    await expect(
      f.t.mutation(internal.invites.groupGuestRest.accept, {
        personId: f.owner.personId,
        userId: f.owner.user._id,
        credentialId: credential.credentialId,
        token: invitation.token,
      })
    ).rejects.toThrow('credential');
  }
  const approval = await authorize(f, {
    scopes: 'openid events.read',
    actions: ['events.read'],
    selector,
    background: false,
  });
  const tokens = await (
    await token(f.t, exchange(f.appId, approval.code))
  ).json();
  headers.push({ Authorization: `Bearer ${tokens.access_token}` });
  for (const header of headers)
    for (const action of ['verify', 'accept']) {
      const response = await f.t.fetch(
        `/api/v2/invites/${invitation.token}/group-event/${action}`,
        { method: 'POST', headers: header }
      );
      expect(response.status).toBe(403);
      expect(await response.json()).not.toHaveProperty('event');
    }
  for (const header of headers) {
    for (const [path, method] of [
      [`/invites/group-events/${event.eventId}`, 'GET'],
      [`/invites/group-events/${event.eventId}`, 'POST'],
      [
        `/invites/group-events/${event.eventId}/${invitation.inviteId}`,
        'DELETE',
      ],
      [
        `/invites/group-events/${event.eventId}/${invitation.inviteId}/retry`,
        'POST',
      ],
    ] as const) {
      const response = await f.t.fetch('/api/v2' + path, {
        method,
        headers: header,
      });
      expect(response.status).toBe(403);
    }
  }
});
