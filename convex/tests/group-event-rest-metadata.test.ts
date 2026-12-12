import { afterEach, expect, it, vi } from 'vitest';
import { api, components } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  async function actor(name: string) {
    const account = await createAuthAccount(t, name);
    const key = `grp_metadata_${name}`;
    const hash = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(key)
    );
    await t.mutation(components.betterAuth.adapter.create, {
      input: {
        model: 'apikey',
        data: {
          userId: account.user._id,
          key: btoa(String.fromCharCode(...new Uint8Array(hash)))
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, ''),
          enabled: true,
          permissions: JSON.stringify({ events: ['read'] }),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
    });
    return {
      ...account,
      key,
      read: (eventId: string) =>
        t.fetch(`/api/v2/events/${eventId}`, { headers: { 'x-api-key': key } }),
    };
  }
  const owner = await actor('metadata-owner');
  const creator = await actor('metadata-creator');
  const outsider = await actor('metadata-outsider');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Private group identity',
  });
  const invite = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId, inviteePersonId: creator.personId }
  );
  await creator.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invite.inviteId,
  });
  await owner.auth.mutation(api.groupEvents.mutations.setCreationPolicy, {
    groupId,
    policy: 'MEMBERS',
  });
  const created = await creator.auth.mutation(
    api.events.mutations.createEvent,
    { category: 'GROUP', groupId, title: 'Community plans' }
  );
  return { t, owner, creator, outsider, groupId, ...created };
}

it('shows derived manager authority separately from personal participation on authorized Group Event detail', async () => {
  const { owner, creator, outsider, groupId, eventId, membershipId } =
    await fixture();
  const managed = await owner.read(eventId);
  expect(managed.status, await managed.clone().text()).toBe(200);
  const managerDetail = await managed.json();
  expect(managerDetail).toMatchObject({
    groupGuestPolicy: { enabled: false },
    category: 'GROUP',
    groupId,
    viewerAuthority: {
      effectiveRole: 'ORGANIZER',
      derivedFromGroup: true,
      participation: null,
    },
  });
  expect(managerDetail).not.toHaveProperty('group');
  expect(managerDetail).not.toHaveProperty('groupName');
  const participant = await creator.read(eventId);
  expect(participant.status, await participant.clone().text()).toBe(200);
  expect(await participant.json()).toMatchObject({
    groupGuestPolicy: { enabled: false },
    category: 'GROUP',
    groupId,
    viewerAuthority: {
      effectiveRole: 'ORGANIZER',
      derivedFromGroup: false,
      participation: { membershipId, role: 'ORGANIZER', rsvpStatus: 'PENDING' },
    },
  });
  const denied = await outsider.read(eventId);
  expect(denied.status).toBe(403);
  expect(await denied.json()).not.toHaveProperty('title');
});

it('omits Group-only metadata from Independent detail and denies departed participants', async () => {
  const { owner, creator, groupId, eventId } = await fixture();
  const independent = await owner.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Independent plans' }
  );
  const response = await owner.read(independent.eventId);
  expect(response.status).toBe(200);
  const detail = await response.json();
  expect(detail).not.toHaveProperty('groupGuestPolicy');
  expect(detail).not.toHaveProperty('category');
  expect(detail).not.toHaveProperty('groupId');
  expect(detail).not.toHaveProperty('viewerAuthority');
  await creator.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId,
  });
  const departed = await creator.read(eventId);
  expect(departed.status).toBe(403);
  expect(await departed.json()).not.toHaveProperty('viewerAuthority');
});

it('projects human authority only after selected Event scope and never gives an Integration sponsor attendance', async () => {
  const { t, creator, groupId, eventId, membershipId } = await fixture();
  const other = await creator.auth.mutation(api.events.mutations.createEvent, {
    title: 'Another Event',
  });
  for (const principalKind of ['user', 'integration'] as const) {
    const credential = await creator.auth.mutation(
      api.authorization.mutations.issue,
      {
        name: `Metadata ${principalKind}`,
        principalKind,
        actions: ['events.read'],
        selector: { kind: 'selected', eventIds: [eventId] },
      }
    );
    const read = (id: string) =>
      t.fetch(`/api/v2/events/${id}`, {
        headers: { 'x-api-key': credential.key },
      });
    const response = await read(eventId);
    expect(response.status, await response.clone().text()).toBe(200);
    const detail = await response.json();
    expect(detail).toMatchObject({ category: 'GROUP', groupId });
    if (principalKind === 'user')
      expect(detail.viewerAuthority).toMatchObject({
        derivedFromGroup: false,
        participation: { membershipId },
      });
    else {
      expect(detail).not.toHaveProperty('viewerAuthority');
      expect(detail).not.toHaveProperty('groupGuestPolicy');
    }
    expect((await read(other.eventId)).status).toBe(403);
  }
});

it('shows live guest policy only to an effective Organizer, not an ordinary attendee', async () => {
  const { t, owner, creator, eventId, membershipId } = await fixture();
  await t.run(async ctx => {
    await ctx.db.patch(eventId, { allowExternalGuests: true });
    await ctx.db.patch(membershipId, { role: 'ATTENDEE' });
  });
  expect(await (await owner.read(eventId)).json()).toMatchObject({
    groupGuestPolicy: { enabled: true },
  });
  const attendee = await creator.read(eventId);
  expect(attendee.status).toBe(200);
  expect(await attendee.json()).not.toHaveProperty('groupGuestPolicy');
});
