import { afterEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'retirement-owner');
  const member = await createAuthAccount(t, 'retirement-member');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Readers',
  });
  async function joinGroup() {
    const invite = await owner.auth.mutation(
      api.groupInvites.mutations.sendGroupInvite,
      { groupId, inviteePersonId: member.personId }
    );
    await member.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
      inviteId: invite.inviteId,
    });
  }
  await joinGroup();
  const event = await t.mutation(internal.groupEvents.creation.create, {
    personId: owner.personId,
    userId: owner.user._id,
    groupId,
    event: { title: 'Group reading' },
  });
  const joined = await member.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId: event.eventId }
  );
  await member.auth.mutation(api.events.mutations.updateRSVP, {
    eventId: event.eventId,
    rsvpStatus: 'YES',
  });
  return { t, owner, member, groupId, event, joined, joinGroup };
}

it('retires old participation before a fresh explicit Join without restoring RSVP', async () => {
  const f = await fixture();
  await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  await f.joinGroup();
  await expect(
    f.member.auth.mutation(api.events.mutations.joinDiscoverableEvent, {
      eventId: f.event.eventId,
    })
  ).rejects.toThrow('cleanup');
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  const joined = await f.member.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId: f.event.eventId }
  );
  expect(joined).toMatchObject({ role: 'ATTENDEE', rsvpStatus: 'PENDING' });
  expect(joined.membershipId).not.toBe(f.joined.membershipId);
  const records = await f.t.run(ctx =>
    ctx.db
      .query('groupEventParticipationHistory')
      .withIndex('by_membershipId', q =>
        q.eq('membershipId', f.joined.membershipId)
      )
      .collect()
  );
  expect(records).toMatchObject([
    { role: 'ATTENDEE', rsvpStatus: 'YES', eventId: f.event.eventId },
  ]);
  await f.t.mutation(internal.groupEvents.retirement.run, {
    departureId: records[0].departureId,
  });
  expect(
    await f.member.auth.mutation(api.events.mutations.joinDiscoverableEvent, {
      eventId: f.event.eventId,
    })
  ).toMatchObject({ membershipId: joined.membershipId, rsvpStatus: 'PENDING' });
});

it('blocks stale availability after Group rejoin before Event cleanup', async () => {
  const f = await fixture();
  const eventId = f.event.eventId;
  await f.t.run(async ctx => {
    const dateId = await ctx.db.insert('potentialDateTimes', {
      eventId,
      dateTime: Date.now() + 60_000,
    });
    await ctx.db.insert('availabilities', {
      membershipId: f.joined.membershipId,
      potentialDateTimeId: dateId,
      status: 'YES',
    });
  });
  await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  await f.joinGroup();
  expect(
    await f.t.run(ctx => ctx.db.get(f.joined.membershipId))
  ).not.toBeNull();
  await expect(
    f.member.auth.query(api.availability.queries.getEventAvailabilityData, {
      eventId,
    })
  ).rejects.toThrow();
  await expect(
    f.member.auth.query(api.availability.queries.getEventPotentialDates, {
      eventId,
    })
  ).rejects.toThrow();
  const owner = await f.owner.auth.query(
    api.availability.queries.getEventAvailabilityData,
    { eventId }
  );
  expect(owner.potentialDateTimes[0].availabilities).toEqual([]);
});

it('preserves completed history across cursor pages when registrations share a wall-clock timestamp', async () => {
  const f = await fixture();
  const now = Date.now();
  const prior = await f.owner.auth.query(
    api.events.lifecycleOperations.getLifecycle,
    { eventId: f.event.eventId }
  );
  await f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
    eventId: f.event.eventId,
    expectedRevision: prior.revision,
    operationId: crypto.randomUUID(),
    action: 'complete',
  });
  const activeEvents = [];
  for (let index = 0; index < 12; index++) {
    const event = await f.t.mutation(internal.groupEvents.creation.create, {
      personId: f.owner.personId,
      userId: f.owner.user._id,
      groupId: f.groupId,
      event: { title: `Future reading ${index}` },
    });
    activeEvents.push(event.eventId);
    await f.member.auth.mutation(api.events.mutations.joinDiscoverableEvent, {
      eventId: event.eventId,
    });
  }
  vi.setSystemTime(now + 1000);
  const times = await f.t.run(async ctx =>
    Promise.all(activeEvents.map(async id => (await ctx.db.get(id))?.createdAt))
  );
  expect(new Set(times).size).toBe(1);
  await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(
    await f.member.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toMatchObject({ readOnly: true });
  const state = await f.t.run(async ctx => ({
    departure: await ctx.db
      .query('groupMembershipDepartures')
      .withIndex('by_groupId_and_personId', q =>
        q.eq('groupId', f.groupId).eq('personId', f.member.personId)
      )
      .unique(),
    registrations: await ctx.db
      .query('memberships')
      .withIndex('by_person', q => q.eq('personId', f.member.personId))
      .collect(),
    retired: await ctx.db.query('groupEventParticipationHistory').collect(),
  }));
  expect(state.departure).toMatchObject({ cleanup: 'COMPLETE' });
  expect(state.registrations).toMatchObject([{ _id: f.joined.membershipId }]);
  expect(state.retired).toHaveLength(12);
  expect(state.retired.map(record => record.eventId).sort()).toEqual(
    activeEvents.sort()
  );
});

it('keeps cleanup pending until bounded availability and preferences are removed', async () => {
  const f = await fixture();
  await f.t.run(async ctx => {
    for (let index = 0; index < 30; index++) {
      const dateId = await ctx.db.insert('potentialDateTimes', {
        eventId: f.event.eventId,
        dateTime: Date.now() + (index + 1) * 60_000,
      });
      await ctx.db.insert('availabilities', {
        membershipId: f.joined.membershipId,
        potentialDateTimeId: dateId,
        status: 'YES',
      });
    }
    await ctx.db.insert('reminderOptOuts', {
      personId: f.member.personId,
      eventId: f.event.eventId,
      optedOutAt: Date.now(),
    });
    await ctx.db.insert('addonOptOuts', {
      personId: f.member.personId,
      eventId: f.event.eventId,
      addonType: 'reminders',
      optedOutAt: Date.now(),
    });
  });
  await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  const departure = await f.t.run(ctx =>
    ctx.db
      .query('groupMembershipDepartures')
      .withIndex('by_groupId_and_personId', q =>
        q.eq('groupId', f.groupId).eq('personId', f.member.personId)
      )
      .unique()
  );
  if (!departure) throw new Error('Missing committed departure');
  await f.t.mutation(internal.groupEvents.retirement.run, {
    departureId: departure._id,
  });
  expect(await f.t.run(ctx => ctx.db.get(departure._id))).toMatchObject({
    cleanup: 'PENDING',
  });
  expect(
    await f.t.run(ctx => ctx.db.get(f.joined.membershipId))
  ).not.toBeNull();
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  const remaining = await f.t.run(async ctx => ({
    membership: await ctx.db.get(f.joined.membershipId),
    availabilities: await ctx.db
      .query('availabilities')
      .withIndex('by_membership', q =>
        q.eq('membershipId', f.joined.membershipId)
      )
      .collect(),
    preferences: await ctx.db.query('addonOptOuts').collect(),
    reminders: await ctx.db.query('reminderOptOuts').collect(),
    history: await ctx.db.query('groupEventParticipationHistory').collect(),
    departure: await ctx.db.get(departure._id),
  }));
  expect(remaining.membership).toBeNull();
  expect(remaining.availabilities).toEqual([]);
  expect(remaining.preferences).toEqual([]);
  expect(remaining.reminders).toEqual([]);
  expect(remaining.history).toHaveLength(1);
  expect(remaining.departure).toMatchObject({ cleanup: 'COMPLETE' });
});

it('removes retired participation history when its Event is deleted', async () => {
  const f = await fixture();
  await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(
    await f.t.run(ctx =>
      ctx.db.query('groupEventParticipationHistory').collect()
    )
  ).toHaveLength(1);
  await f.owner.auth.mutation(api.events.mutations.deleteEvent, {
    eventId: f.event.eventId,
  });
  expect(
    await f.t.run(ctx =>
      ctx.db.query('groupEventParticipationHistory').collect()
    )
  ).toEqual([]);
});

it('cannot retire a fresh registration while an older departure still has later cursor pages', async () => {
  const f = await fixture();
  for (let index = 0; index < 10; index++) {
    const event = await f.t.mutation(internal.groupEvents.creation.create, {
      personId: f.owner.personId,
      userId: f.owner.user._id,
      groupId: f.groupId,
      event: { title: `Other gathering ${index}` },
    });
    await f.member.auth.mutation(api.events.mutations.joinDiscoverableEvent, {
      eventId: event.eventId,
    });
  }
  await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  const departure = await f.t.run(ctx =>
    ctx.db
      .query('groupMembershipDepartures')
      .withIndex('by_groupId_and_personId', q =>
        q.eq('groupId', f.groupId).eq('personId', f.member.personId)
      )
      .unique()
  );
  if (!departure) throw new Error('Missing committed departure');
  await f.t.mutation(internal.groupEvents.retirement.run, {
    departureId: departure._id,
  });
  expect(await f.t.run(ctx => ctx.db.get(departure._id))).toMatchObject({
    cleanup: 'PENDING',
  });
  expect(await f.t.run(ctx => ctx.db.get(f.joined.membershipId))).toBeNull();
  await f.joinGroup();
  const fresh = await f.member.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId: f.event.eventId }
  );
  await f.member.auth.mutation(api.events.mutations.updateRSVP, {
    eventId: f.event.eventId,
    rsvpStatus: 'MAYBE',
  });
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(
    await f.member.auth.mutation(api.events.mutations.joinDiscoverableEvent, {
      eventId: f.event.eventId,
    })
  ).toMatchObject({ membershipId: fresh.membershipId, rsvpStatus: 'MAYBE' });
});
