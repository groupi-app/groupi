import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../_generated/api';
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
  const owner = await createAuthAccount(t, 'departure-owner');
  const member = await createAuthAccount(t, 'departure-member');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Readers',
  });
  const offer = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId, inviteePersonId: member.personId }
  );
  await member.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: offer.inviteId,
  });
  const event = await owner.auth.mutation(api.events.mutations.createEvent, {
    title: 'Group reading',
  });
  await t.run(ctx =>
    ctx.db.patch(event.eventId, { category: 'GROUP', groupId })
  );
  const departureRecords = () =>
    t.run(ctx =>
      ctx.db
        .query('groupMembershipDepartures')
        .withIndex('by_groupId_and_personId', q =>
          q.eq('groupId', groupId).eq('personId', member.personId)
        )
        .collect()
    );
  return { t, owner, member, groupId, event, departureRecords };
}

it('records one ended membership lifetime atomically with a repeated public leave', async () => {
  const f = await fixture();
  const before = Date.now();
  await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  expect(await f.departureRecords()).toMatchObject([
    { groupId: f.groupId, personId: f.member.personId },
  ]);
  expect((await f.departureRecords())[0].endedAt).toBeGreaterThanOrEqual(
    before
  );
  await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  expect(await f.departureRecords()).toHaveLength(1);
});

it.each(['remove', 'ban'] as const)(
  'retains the ended lifetime across %s and fresh Group admission',
  async action => {
    const f = await fixture();
    const args = { groupId: f.groupId, personId: f.member.personId };
    if (action === 'remove')
      await f.owner.auth.mutation(
        api.groupModeration.mutations.removeGroupMember,
        args
      );
    else {
      await f.owner.auth.mutation(
        api.groupModeration.mutations.banGroupPerson,
        args
      );
      await f.owner.auth.mutation(
        api.groupModeration.mutations.liftGroupBan,
        args
      );
    }
    const [first] = await f.departureRecords();
    expect(first).toMatchObject(args);
    const offer = await f.owner.auth.mutation(
      api.groupInvites.mutations.sendGroupInvite,
      { groupId: f.groupId, inviteePersonId: f.member.personId }
    );
    await f.member.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
      inviteId: offer.inviteId,
    });
    await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
      groupId: f.groupId,
    });
    const records = await f.departureRecords();
    expect(records).toHaveLength(2);
    expect(records[0]).toEqual(first);
    expect(records[1].groupMembershipId).not.toBe(first.groupMembershipId);
  }
);

it('records the departure when coordinated exclusion commits before delayed cleanup', async () => {
  const f = await fixture();
  const intent = {
    groupId: f.groupId,
    personId: f.member.personId,
    operationId: crypto.randomUUID(),
  };
  const receipt = await f.owner.auth.mutation(
    api.groups.expulsions.expel,
    intent
  );
  expect(receipt).toMatchObject({ exclusion: 'active', cleanup: 'pending' });
  expect(await f.departureRecords()).toHaveLength(1);
  await f.owner.auth.mutation(api.groups.expulsions.expel, intent);
  expect(await f.departureRecords()).toHaveLength(1);
});

it('records the ended membership when the departing account is removed', async () => {
  const f = await fixture();
  await f.member.auth.mutation(api.users.mutations.deleteUserAccount, {
    confirmation: 'departure-member',
  });
  const [record] = await f.departureRecords();
  expect(record).toMatchObject({
    groupId: f.groupId,
    personId: f.member.personId,
  });
  expect(
    await f.owner.auth.query(api.groups.queries.getGroup, {
      groupId: f.groupId,
    })
  ).toMatchObject({ memberCount: 1 });
});

it('keeps ordinary Group departures without owning Events free of departure records', async () => {
  const f = await fixture();
  await f.t.run(ctx =>
    ctx.db.patch(f.event.eventId, { category: undefined, groupId: undefined })
  );
  await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  expect(await f.departureRecords()).toEqual([]);
});

it('retains the departed lifetime when a completed Group is retired', async () => {
  const f = await fixture();
  await f.t.run(ctx =>
    ctx.db.patch(f.event.eventId, { completedAt: Date.now() - 1000 })
  );
  await f.owner.auth.mutation(api.groups.mutations.deleteGroup, {
    groupId: f.groupId,
  });
  expect(await f.departureRecords()).toHaveLength(1);
  expect(
    await f.t.query(api.groups.queries.getGroupLanding, { groupId: f.groupId })
  ).toBeNull();
});
