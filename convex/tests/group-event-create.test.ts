import { afterEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'group-create-owner');
  const member = await createAuthAccount(t, 'group-create-member');
  const outsider = await createAuthAccount(t, 'group-create-outsider');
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
  return { t, owner, member, outsider, groupId };
}

it('atomically creates a private Group Event and one Pending Organizer registration', async () => {
  const { t, owner, groupId } = await fixture();
  const start = new Date(Date.now() + 86400000).toISOString();
  const result = await t.mutation(internal.groupEvents.creation.create, {
    personId: owner.personId,
    userId: owner.user._id,
    groupId,
    event: {
      title: 'Group plans',
      visibility: 'PUBLIC',
      potentialDateTimes: [start],
    },
  });
  const event = await t.run(ctx => ctx.db.get(result.eventId));
  expect(event).toMatchObject({
    category: 'GROUP',
    groupId,
    visibility: 'PRIVATE',
    admissionPolicy: 'DIRECT',
    allowExternalGuests: false,
    memberCount: 1,
  });
  const membership = await t.run(ctx => ctx.db.get(result.membershipId));
  const groupMembership = await t.run(ctx =>
    ctx.db
      .query('groupMemberships')
      .withIndex('by_groupId_and_personId', q =>
        q.eq('groupId', groupId).eq('personId', owner.personId)
      )
      .unique()
  );
  expect(membership).toMatchObject({
    role: 'ORGANIZER',
    rsvpStatus: 'PENDING',
    groupMembershipId: groupMembership?._id,
  });
  expect(
    await t.run(ctx =>
      ctx.db
        .query('memberships')
        .withIndex('by_event', q => q.eq('eventId', result.eventId))
        .collect()
    )
  ).toHaveLength(1);
  expect(
    await t.run(ctx =>
      ctx.db
        .query('groupEventAudiences')
        .withIndex('by_eventId', q => q.eq('eventId', result.eventId))
        .collect()
    )
  ).toHaveLength(0);
  expect(
    await t.run(ctx =>
      ctx.db
        .query('availabilities')
        .withIndex('by_membership', q =>
          q.eq('membershipId', result.membershipId)
        )
        .collect()
    )
  ).toHaveLength(0);
  expect(
    (
      await owner.auth.query(api.events.queries.getEventLogistics, {
        eventId: result.eventId,
      })
    ).event.title
  ).toBe('Group plans');
});

it('enforces current Group creation policy and actor identity with no partial Event writes', async () => {
  const { t, owner, member, outsider, groupId } = await fixture();
  const create = (personId: typeof member.personId, userId: string) =>
    t.mutation(internal.groupEvents.creation.create, {
      personId,
      userId,
      groupId,
      event: { title: 'Restricted' },
    });
  await expect(create(member.personId, member.user._id)).rejects.toThrow();
  await expect(create(outsider.personId, outsider.user._id)).rejects.toThrow();
  await expect(create(owner.personId, outsider.user._id)).rejects.toThrow();
  expect(await t.run(ctx => ctx.db.query('events').collect())).toHaveLength(0);
  await owner.auth.mutation(api.groupEvents.mutations.setCreationPolicy, {
    groupId,
    policy: 'MEMBERS',
  });
  const result = await create(member.personId, member.user._id);
  expect(
    (await t.run(ctx => ctx.db.get(result.membershipId)))?.rsvpStatus
  ).toBe('PENDING');
  expect(
    await owner.auth.query(api.groupEvents.queries.getEventContext, {
      eventId: result.eventId,
    })
  ).toMatchObject({ effectiveRole: 'ORGANIZER', membershipId: null });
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
  await expect(create(member.personId, member.user._id)).rejects.toThrow();
  await expect(
    t.mutation(internal.groupEvents.creation.create, {
      personId: owner.personId,
      userId: owner.user._id,
      groupId,
      event: { title: 'Invalid dates', chosenDateTime: 'not a date' },
    })
  ).rejects.toThrow();
  expect(await t.run(ctx => ctx.db.query('events').collect())).toHaveLength(1);
});
