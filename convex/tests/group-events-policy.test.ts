import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

it('defaults Group Event creation to managers and keeps independent sharing separate', async () => {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'group-events-owner');
  const member = await createAuthAccount(t, 'group-events-member');
  const outsider = await createAuthAccount(t, 'group-events-outsider');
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
  expect(
    await owner.auth.query(api.groupEvents.queries.getCreationContext, {
      groupId,
    })
  ).toEqual({ policy: 'MANAGERS', canCreate: true, canManagePolicy: true });
  expect(
    await member.auth.query(api.groupEvents.queries.getCreationContext, {
      groupId,
    })
  ).toEqual({ policy: 'MANAGERS', canCreate: false, canManagePolicy: false });
  expect(
    await outsider.auth.query(api.groupEvents.queries.getCreationContext, {
      groupId,
    })
  ).toBeNull();
  expect(
    await t.query(api.groupEvents.queries.getCreationContext, { groupId })
  ).toBeNull();
  await expect(
    member.auth.mutation(api.groupEvents.mutations.setCreationPolicy, {
      groupId,
      policy: 'MEMBERS',
    })
  ).rejects.toThrow();
  await owner.auth.mutation(
    api.groupEventAudiences.mutations.configureGroupEventSharing,
    {
      groupId,
      policy: 'MEMBERS',
    }
  );
  expect(
    await member.auth.query(api.groupEvents.queries.getCreationContext, {
      groupId,
    })
  ).toMatchObject({ policy: 'MANAGERS', canCreate: false });
  await owner.auth.mutation(api.groupEvents.mutations.setCreationPolicy, {
    groupId,
    policy: 'MEMBERS',
  });
  const savedGroup = await owner.auth.query(api.groups.queries.getGroup, {
    groupId,
  });
  expect(savedGroup?.eventCreationPolicy).toBe('MEMBERS');
  const directory = await owner.auth.query(api.groups.queries.listGroups, {
    paginationOpts: { cursor: null, numItems: 10 },
  });
  expect(
    directory.page.find(group => group._id === groupId)?.eventCreationPolicy
  ).toBe('MEMBERS');
  expect(
    await member.auth.query(api.groupEvents.queries.getCreationContext, {
      groupId,
    })
  ).toEqual({ policy: 'MEMBERS', canCreate: true, canManagePolicy: false });
  const { eventId } = await owner.auth.mutation(
    api.events.mutations.createEvent,
    {
      title: 'Independent shared Event',
      groupId,
    }
  );
  const event = await t.run(ctx => ctx.db.get(eventId));
  expect(event?.category).toBeUndefined();
  expect(event?.groupId).toBeUndefined();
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
  expect(
    await member.auth.query(api.groupEvents.queries.getCreationContext, {
      groupId,
    })
  ).toMatchObject({ canCreate: false });
  expect(
    await owner.auth.query(api.groupEvents.queries.getCreationContext, {
      groupId,
    })
  ).toMatchObject({ canCreate: true });
});

it('keeps Group eligibility and derived manager authority distinct from participation', async () => {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'group-context-owner');
  const member = await createAuthAccount(t, 'group-context-member');
  const outsider = await createAuthAccount(t, 'group-context-outsider');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Readers',
  });
  const invite = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    {
      groupId,
      inviteePersonId: member.personId,
    }
  );
  await member.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invite.inviteId,
  });
  const { eventId, membershipId } = await owner.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Restricted', visibility: 'PUBLIC' }
  );
  await t.run(async ctx => {
    await ctx.db.patch(eventId, { category: 'GROUP', groupId });
    await ctx.db.delete(membershipId);
  });
  expect(
    await owner.auth.query(api.groupEvents.queries.getEventContext, { eventId })
  ).toMatchObject({
    groupId,
    eligible: true,
    isManager: true,
    canOpenGroup: true,
    effectiveRole: 'ORGANIZER',
    namedRole: null,
    membershipId: null,
  });
  await expect(
    owner.auth.query(api.events.queries.getSettings, { eventId })
  ).resolves.toMatchObject({
    role: 'ORGANIZER',
    audiences: { friendsShared: null, canManageEvent: false, groups: [] },
  });
  expect(
    await member.auth.query(api.groupEvents.queries.getEventContext, {
      eventId,
    })
  ).toMatchObject({
    eligible: true,
    isManager: false,
    canOpenGroup: true,
    effectiveRole: null,
    membershipId: null,
  });
  expect(
    await outsider.auth.query(api.groupEvents.queries.getEventContext, {
      eventId,
    })
  ).toBeNull();
  await expect(
    outsider.auth.query(api.events.queries.getEventLogistics, { eventId })
  ).rejects.toThrow();
  await expect(
    t.query(api.events.queries.getEventLogistics, { eventId })
  ).rejects.toThrow();
  await owner.auth.mutation(api.events.mutations.updateEvent, {
    eventId,
    title: 'Managed without attendance',
  });
  expect(
    (await owner.auth.query(api.events.queries.getEventLogistics, { eventId }))
      .event.title
  ).toBe('Managed without attendance');
  expect(
    await owner.auth.query(api.groupEvents.queries.getEventContext, { eventId })
  ).toMatchObject({ membershipId: null });
  const stamp = await t.run(async ctx => {
    const groupMember = await ctx.db
      .query('groupMemberships')
      .withIndex('by_groupId_and_personId', q =>
        q.eq('groupId', groupId).eq('personId', member.personId)
      )
      .unique();
    if (!groupMember) throw new Error('Fixture membership missing');
    await ctx.db.insert('memberships', {
      eventId,
      personId: member.personId,
      groupMembershipId: groupMember._id,
      role: 'ATTENDEE',
      rsvpStatus: 'YES',
    });
    return groupMember._id;
  });
  expect(
    await member.auth.query(api.groupEvents.queries.getEventContext, {
      eventId,
    })
  ).toMatchObject({ effectiveRole: 'ATTENDEE' });
  await member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId,
  });
  await expect(
    member.auth.query(api.events.queries.getEventLogistics, { eventId })
  ).rejects.toThrow();
  await expect(
    member.auth.query(api.events.queries.getEventHeader, { eventId })
  ).rejects.toThrow();
  const again = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId, inviteePersonId: member.personId }
  );
  await member.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: again.inviteId,
  });
  expect(
    await member.auth.query(api.groupEvents.queries.getEventContext, {
      eventId,
    })
  ).toMatchObject({ eligible: true, effectiveRole: null, membershipId: null });
  const current = await t.run(ctx =>
    ctx.db
      .query('groupMemberships')
      .withIndex('by_groupId_and_personId', q =>
        q.eq('groupId', groupId).eq('personId', member.personId)
      )
      .unique()
  );
  expect(current?._id).not.toBe(stamp);
});
