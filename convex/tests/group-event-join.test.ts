import { afterEach, expect, it, vi } from 'vitest';
import { api, components } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'group-join-owner');
  const member = await createAuthAccount(t, 'group-join-member');
  const outsider = await createAuthAccount(t, 'group-join-outsider');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Readers',
  });
  const invite = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId, inviteePersonId: member.personId }
  );
  await member.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invite.inviteId,
  });
  const { eventId, membershipId } = await owner.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Group plans' }
  );
  await t.run(async ctx => {
    await ctx.db.patch(eventId, { category: 'GROUP', groupId, memberCount: 0 });
    await ctx.db.delete(membershipId);
  });
  return { t, owner, member, outsider, groupId, eventId };
}

it('explicitly joins current Group members with Pending RSVP and preserves their response on retry', async () => {
  const { t, owner, member, groupId, eventId } = await fixture();
  const joined = await member.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId }
  );
  expect(joined).toMatchObject({
    role: 'ATTENDEE',
    rsvpStatus: 'PENDING',
    success: true,
  });
  const membership = await t.run(ctx => ctx.db.get(joined.membershipId));
  const groupMembership = await t.run(ctx =>
    ctx.db
      .query('groupMemberships')
      .withIndex('by_groupId_and_personId', q =>
        q.eq('groupId', groupId).eq('personId', member.personId)
      )
      .unique()
  );
  expect(membership?.groupMembershipId).toBe(groupMembership?._id);
  expect(
    await owner.auth.query(api.groupEvents.queries.getEventContext, { eventId })
  ).toMatchObject({ effectiveRole: 'ORGANIZER', membershipId: null });
  await member.auth.mutation(api.events.mutations.updateRSVP, {
    eventId,
    rsvpStatus: 'YES',
  });
  const repeated = await member.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId }
  );
  expect(repeated).toEqual({
    membershipId: joined.membershipId,
    role: 'ATTENDEE',
    rsvpStatus: 'YES',
    success: true,
  });
  expect((await t.run(ctx => ctx.db.get(eventId)))?.memberCount).toBe(1);
  expect(
    await t.run(ctx =>
      ctx.db
        .query('memberships')
        .withIndex('by_event', q => q.eq('eventId', eventId))
        .collect()
    )
  ).toHaveLength(1);
  const ownerJoined = await owner.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId }
  );
  expect(ownerJoined).toMatchObject({
    role: 'ATTENDEE',
    rsvpStatus: 'PENDING',
  });
  expect(
    await owner.auth.query(api.groupEvents.queries.getEventContext, { eventId })
  ).toMatchObject({
    effectiveRole: 'ORGANIZER',
    membershipId: ownerJoined.membershipId,
  });
});

it('denies outsiders and required-onboarding members before inserting participation', async () => {
  const { t, owner, member, outsider, groupId, eventId } = await fixture();
  await expect(
    outsider.auth.mutation(api.events.mutations.joinDiscoverableEvent, {
      eventId,
    })
  ).rejects.toThrow();
  await owner.auth.mutation(
    api.groupQuestionnaires.mutations.configureJoiningQuestionnaire,
    {
      groupId,
      enabled: true,
      requiredCompletion: true,
      questions: [
        { id: 'book', label: 'Book', type: 'SHORT_ANSWER', required: true },
      ],
    }
  );
  await expect(
    member.auth.mutation(api.events.mutations.joinDiscoverableEvent, {
      eventId,
    })
  ).rejects.toThrow();
  expect(
    await t.run(ctx =>
      ctx.db
        .query('memberships')
        .withIndex('by_event', q => q.eq('eventId', eventId))
        .collect()
    )
  ).toHaveLength(0);
});

it('requires stale registration cleanup before a returning member can join afresh', async () => {
  const { t, owner, member, groupId, eventId } = await fixture();
  const joined = await member.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId }
  );
  await member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId,
  });
  const invite = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId, inviteePersonId: member.personId }
  );
  await member.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invite.inviteId,
  });
  await expect(
    member.auth.mutation(api.events.mutations.joinDiscoverableEvent, {
      eventId,
    })
  ).rejects.toThrow('cleanup');
  expect(
    (await t.run(ctx => ctx.db.get(joined.membershipId)))?.rsvpStatus
  ).toBe('PENDING');
});

it('returns the current Group Event RSVP through authenticated REST retries', async () => {
  const { t, member, eventId } = await fixture();
  const key = 'group-event-join-api-key';
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(key)
  );
  await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: 'apikey',
      data: {
        userId: member.user._id,
        key: btoa(String.fromCharCode(...new Uint8Array(hash)))
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, ''),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        enabled: true,
      },
    },
  });
  const join = () =>
    t.fetch(`/api/v2/events/${eventId}/join`, {
      method: 'POST',
      headers: { 'x-api-key': key },
    });
  const first = await join();
  expect(first.status, await first.clone().text()).toBe(200);
  const joined = await first.json();
  expect(joined).toMatchObject({ role: 'ATTENDEE', rsvpStatus: 'PENDING' });
  await member.auth.mutation(api.events.mutations.updateRSVP, {
    eventId,
    rsvpStatus: 'MAYBE',
  });
  const retried = await join();
  expect(retried.status, await retried.clone().text()).toBe(200);
  expect(await retried.json()).toMatchObject({
    membershipId: joined.membershipId,
    role: 'ATTENDEE',
    rsvpStatus: 'MAYBE',
  });
});
