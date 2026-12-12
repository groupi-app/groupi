import { afterEach, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  async function actor(name: string) {
    const account = await createAuthAccount(t, name);
    const key = `grp_list_${name}`;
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
      list: (query = '') =>
        t.fetch(`/api/v2/events${query}`, { headers: { 'x-api-key': key } }),
    };
  }
  const owner = await actor('group-list-owner');
  const member = await actor('group-list-member');
  const independent = await member.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Independent commitment' }
  );
  const groupIds = [];
  const events = [];
  for (const name of ['Departing community', 'Current community']) {
    const groupId = await owner.auth.mutation(
      api.groups.mutations.createGroup,
      { name }
    );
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
    events.push(
      await t.mutation(internal.groupEvents.creation.create, {
        personId: member.personId,
        userId: member.user._id,
        groupId,
        event: { title: name },
      })
    );
    groupIds.push(groupId);
  }
  return {
    t,
    owner,
    member,
    independent,
    departedGroup: groupIds[0],
    currentGroup: groupIds[1],
    stale: events[0],
    current: events[1],
  };
}

it('filters departed and rejoined Group registrations from My Events while retaining current and Independent participation', async () => {
  const { t, owner, member, independent, departedGroup, stale, current } =
    await fixture();
  expect(
    (await (await member.list()).json()).map(
      (event: { id: string }) => event.id
    )
  ).toEqual([independent.eventId, stale.eventId, current.eventId]);
  const initialPage = await (
    await member.list('?pagination=cursor&limit=20')
  ).json();
  expect(initialPage.items.map((event: { id: string }) => event.id)).toEqual([
    independent.eventId,
    stale.eventId,
    current.eventId,
  ]);
  expect(await (await owner.list()).json()).toEqual([]);
  await member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: departedGroup,
  });
  expect(await t.run(ctx => ctx.db.get(stale.membershipId))).not.toBeNull();
  expect(
    (await (await member.list()).json()).map(
      (event: { id: string }) => event.id
    )
  ).toEqual([independent.eventId, current.eventId]);
  const invitation = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId: departedGroup, inviteePersonId: member.personId }
  );
  await member.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invitation.inviteId,
  });
  expect(
    (await (await member.list()).json()).map(
      (event: { id: string }) => event.id
    )
  ).toEqual([independent.eventId, current.eventId]);
});

it('preserves raw membership cursor progress across an empty stale Group registration page', async () => {
  const { owner, member, independent, departedGroup, stale, current } =
    await fixture();
  await member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: departedGroup,
  });
  const invitation = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId: departedGroup, inviteePersonId: member.personId }
  );
  await member.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invitation.inviteId,
  });
  const first = await (await member.list('?pagination=cursor&limit=1')).json();
  expect(first.items.map((event: { id: string }) => event.id)).toEqual([
    independent.eventId,
  ]);
  expect(first.nextCursor).toEqual(expect.any(String));
  const empty = await (
    await member.list(
      `?pagination=cursor&limit=1&cursor=${encodeURIComponent(first.nextCursor)}`
    )
  ).json();
  expect(empty.items).toEqual([]);
  expect(empty.nextCursor).toEqual(expect.any(String));
  const last = await (
    await member.list(
      `?pagination=cursor&limit=1&cursor=${encodeURIComponent(empty.nextCursor)}`
    )
  ).json();
  expect(last.items.map((event: { id: string }) => event.id)).toEqual([
    current.eventId,
  ]);
  expect(last.items.map((event: { id: string }) => event.id)).not.toContain(
    stale.eventId
  );
  if (last.nextCursor !== null) {
    const terminal = await (
      await member.list(
        `?pagination=cursor&limit=1&cursor=${encodeURIComponent(last.nextCursor)}`
      )
    ).json();
    expect(terminal.items).toEqual([]);
    expect(terminal.nextCursor).toBeNull();
  }
});

it('counts only current Group participants in both REST list variants before physical cleanup', async () => {
  const { t, owner, member, independent, currentGroup, current } =
    await fixture();
  const departing = await createAuthAccount(t, 'count-departing-member');
  const invitation = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId: currentGroup, inviteePersonId: departing.personId }
  );
  await departing.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invitation.inviteId,
  });
  const joined = await departing.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId: current.eventId }
  );
  await departing.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: currentGroup,
  });
  expect(await t.run(ctx => ctx.db.get(joined.membershipId))).not.toBeNull();
  expect((await t.run(ctx => ctx.db.get(current.eventId)))?.memberCount).toBe(
    2
  );
  const legacy = await (await member.list()).json();
  const paginated = await (
    await member.list('?pagination=cursor&limit=20')
  ).json();
  for (const events of [legacy, paginated.items]) {
    expect(
      events.find((event: { id: string }) => event.id === current.eventId)
    ).toMatchObject({ memberCount: 1 });
    expect(
      events.find((event: { id: string }) => event.id === independent.eventId)
    ).toMatchObject({ memberCount: 1 });
  }
});
