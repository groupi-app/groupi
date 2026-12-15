import { afterEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'projection-group-owner');
  const member = await createAuthAccount(t, 'projection-group-member');
  const departed = await createAuthAccount(t, 'projection-group-departed');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Event community',
  });
  const { eventId } = await owner.auth.mutation(
    api.events.mutations.createEvent,
    {
      title: 'Private Group Event',
    }
  );
  await t.run(async ctx => {
    const groupMembershipId = await ctx.db.insert('groupMemberships', {
      groupId,
      personId: member.personId,
      role: 'MEMBER',
      joinedAt: Date.now(),
    });
    await ctx.db.insert('memberships', {
      eventId,
      personId: member.personId,
      groupMembershipId,
      role: 'ATTENDEE',
      rsvpStatus: 'PENDING',
    });
    await ctx.db.insert('memberships', {
      eventId,
      personId: departed.personId,
      role: 'ATTENDEE',
      rsvpStatus: 'YES',
    });
    const ownerMembership = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', owner.personId).eq('eventId', eventId)
      )
      .unique();
    await ctx.db.delete(ownerMembership!._id);
    await ctx.db.patch(eventId, { category: 'GROUP', groupId, memberCount: 3 });
  });
  return { t, owner, member, departed, eventId };
}

it('hides detail, attendance, availability and image reads after Group eligibility ends', async () => {
  const f = await fixture();
  for (const ref of [
    api.events.queries.getEventHeader,
    api.events.queries.getEventAttendeesData,
    api.events.queries.getEventAvailabilityData,
    api.events.queries.getEventPotentialDates,
  ])
    await expect(
      f.departed.auth.query(ref, { eventId: f.eventId })
    ).rejects.toThrow();
  await expect(
    f.t.query(internal.files.images.get, {
      eventId: f.eventId,
      personId: f.departed.personId,
      userId: f.departed.user._id,
    })
  ).rejects.toThrow();
  expect(
    (await f.departed.auth.query(api.events.queries.getUserEvents, {})).events
  ).toEqual([]);
  expect(
    (
      await f.departed.auth.query(
        api.events.queries.getUserEventsAndInvites,
        {}
      )
    ).events
  ).toEqual([]);
});

it('projects manager authority separately from attendance and ignores stale cached counts', async () => {
  const f = await fixture();
  const header = await f.owner.auth.query(api.events.queries.getEventHeader, {
    eventId: f.eventId,
  });
  expect(header.effectiveRole).toBe('ORGANIZER');
  expect(header.userMembership).toBeNull();
  expect(header.event.memberCount).toBe(1);
  await expect(
    f.t.query(internal.files.images.get, {
      eventId: f.eventId,
      personId: f.owner.personId,
      userId: f.owner.user._id,
    })
  ).resolves.toMatchObject({ storageId: null, imageUrl: null });
  const roster = await f.owner.auth.query(
    api.events.queries.getEventAttendeesData,
    { eventId: f.eventId }
  );
  expect(roster.effectiveRole).toBe('ORGANIZER');
  expect(roster.userMembership).toBeNull();
  expect(roster.event.memberships.map(member => member.personId)).toEqual([
    f.member.personId,
  ]);
  const availability = await f.owner.auth.query(
    api.events.queries.getEventAvailabilityData,
    { eventId: f.eventId }
  );
  expect(availability.userMembership).toBeNull();
  expect(availability.members.map(member => member.personId)).toEqual([
    f.member.personId,
  ]);
  const current = await f.member.auth.query(
    api.events.queries.getUserEvents,
    {}
  );
  expect(current.events[0].event.memberCount).toBe(1);
  expect(current.events[0].membership.rsvpStatus).toBe('PENDING');
});

it('lets a Group manager read lifecycle and manage a Group Event before and after joining', async () => {
  const { t, owner, member, eventId } = await fixture();
  const args = { eventId };
  const ownerArgs = { ...args, personId: owner.personId };
  const dateTime = Date.now() + 60_000;
  const dateId = await t.run(ctx =>
    ctx.db.insert('potentialDateTimes', {
      eventId,
      dateTime,
      endDateTime: dateTime + 60_000,
      note: 'Organizer scheduling note',
    })
  );
  const memberId = await t.run(async ctx => {
    const membership = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', member.personId).eq('eventId', eventId)
      )
      .unique();
    await ctx.db.insert('availabilities', {
      membershipId: membership!._id,
      potentialDateTimeId: dateId,
      status: 'YES',
      note: 'Private response',
    });
    return membership!._id;
  });

  await expect(
    owner.auth.query(api.events.queries.getEventLogistics, args)
  ).resolves.toMatchObject({ canManageEvent: true, entryAction: 'JOIN' });
  await expect(
    member.auth.query(api.events.queries.getEventLogistics, args)
  ).resolves.toMatchObject({ canManageEvent: false, entryAction: 'MEMBER' });
  await expect(
    owner.auth.query(api.availability.queries.getEventPotentialDates, args)
  ).resolves.toEqual([
    {
      id: dateId,
      eventId,
      dateTime,
      endDateTime: dateTime + 60_000,
      note: 'Organizer scheduling note',
    },
  ]);
  await expect(
    owner.auth.query(api.availability.queries.getEventAvailabilityData, args)
  ).rejects.toThrow('You are not a member of this event');
  await expect(
    t.query(internal.events.managementRest.getSettings, ownerArgs)
  ).resolves.toMatchObject({ eventId });
  await expect(
    t.mutation(internal.events.managementRest.updateSettings, {
      ...ownerArgs,
      body: { permissions: { createPosts: 'MODERATOR' } },
    })
  ).resolves.toMatchObject({ permissions: { createPosts: 'MODERATOR' } });
  await expect(
    t.mutation(internal.events.managementRest.updateRole, {
      ...ownerArgs,
      membershipId: memberId,
      newRole: 'MODERATOR',
    })
  ).resolves.toMatchObject({ personId: member.personId, role: 'MODERATOR' });
  const lifecycle = await owner.auth.query(
    api.events.lifecycleOperations.getLifecycle,
    args
  );
  await expect(
    owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
      ...args,
      expectedRevision: lifecycle.revision,
      operationId: crypto.randomUUID(),
      action: 'reschedule',
      startsAt: dateTime,
      endsAt: dateTime + 60_000,
    })
  ).resolves.toMatchObject({
    outcome: 'committed',
    result: { eventId, completed: false },
  });
  await expect(
    member.auth.query(api.events.lifecycleOperations.getLifecycle, args)
  ).rejects.toThrow('ORGANIZER role required');

  expect(
    (await owner.auth.query(api.events.queries.getEventHeader, args))
      .userMembership
  ).toBeNull();
  await expect(
    t.mutation(internal.events.managementRest.join, ownerArgs)
  ).resolves.toMatchObject({ role: 'ATTENDEE' });
  const availability = await owner.auth.query(
    api.availability.queries.getEventAvailabilityData,
    args
  );
  expect(availability.userRole).toBe('ORGANIZER');
  expect(availability.potentialDateTimes).toMatchObject([
    { _id: dateId, availabilities: [{ membershipId: memberId }] },
  ]);
  expect(
    availability.potentialDateTimes[0].availabilities[0].note
  ).toBeUndefined();
  await expect(
    owner.auth.query(api.events.lifecycleOperations.getLifecycle, args)
  ).resolves.toMatchObject({ revision: expect.any(String) });
  await expect(
    owner.auth.query(api.events.queries.getEventLogistics, args)
  ).resolves.toMatchObject({ canManageEvent: true, entryAction: 'MEMBER' });
});
