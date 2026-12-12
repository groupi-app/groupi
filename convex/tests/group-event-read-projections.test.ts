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
