import { afterEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'group-boundary-owner');
  const moderator = await createAuthAccount(t, 'group-boundary-moderator');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Readers',
  });
  const invitation = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId, inviteePersonId: moderator.personId }
  );
  await moderator.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invitation.inviteId,
  });
  await owner.auth.mutation(api.groupModeration.mutations.setGroupMemberRole, {
    groupId,
    personId: moderator.personId,
    role: 'MODERATOR',
  });
  const event = await t.mutation(internal.groupEvents.creation.create, {
    personId: owner.personId,
    userId: owner.user._id,
    groupId,
    event: { title: 'Group plans' },
  });
  return { t, owner, moderator, groupId, ...event };
}

it('protects current owning Group managers from native Event bans until explicitly demoted', async () => {
  const { t, owner, moderator, groupId, eventId } = await fixture();
  const joined = await moderator.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId }
  );
  await expect(
    owner.auth.mutation(api.events.mutations.banMember, {
      membershipId: joined.membershipId,
    })
  ).rejects.toThrow('PROTECTED_GROUP_MANAGER');
  expect(await t.run(ctx => ctx.db.get(joined.membershipId))).not.toBeNull();
  expect(
    await t.run(ctx =>
      ctx.db
        .query('eventBans')
        .withIndex('by_person_event', q =>
          q.eq('personId', moderator.personId).eq('eventId', eventId)
        )
        .collect()
    )
  ).toHaveLength(0);
  await owner.auth.mutation(api.groupModeration.mutations.setGroupMemberRole, {
    groupId,
    personId: moderator.personId,
    role: 'MEMBER',
  });
  await expect(
    owner.auth.mutation(api.events.mutations.banMember, {
      membershipId: joined.membershipId,
    })
  ).resolves.toEqual({ success: true });
});

it('rejects additional Group and Friends audiences for Group Events', async () => {
  const { t, owner, groupId, eventId } = await fixture();
  const anotherGroup = await owner.auth.mutation(
    api.groups.mutations.createGroup,
    { name: 'Another community' }
  );
  for (const target of [groupId, anotherGroup]) {
    await expect(
      owner.auth.mutation(
        api.groupEventAudiences.mutations.shareEventWithGroup,
        { eventId, groupId: target }
      )
    ).rejects.toThrow('Group Event');
    await expect(
      owner.auth.mutation(
        api.groupEventAudiences.mutations.withdrawGroupEventAudience,
        { eventId, groupId: target }
      )
    ).rejects.toThrow('Group Event');
  }
  await expect(
    owner.auth.mutation(
      api.groupEventAudiences.mutations.setEventFriendsAudience,
      { eventId, enabled: true }
    )
  ).rejects.toThrow('Group Event');
  expect(
    await t.run(ctx =>
      ctx.db
        .query('groupEventAudiences')
        .withIndex('by_eventId', q => q.eq('eventId', eventId))
        .collect()
    )
  ).toHaveLength(0);
  expect(
    (await t.run(ctx => ctx.db.get(eventId)))?.friendsAudienceEnabled
  ).toBeUndefined();
});

it('requires deliberate Group demotion before coordinated expulsion can retire manager authority', async () => {
  const { t, owner, moderator, groupId } = await fixture();
  await expect(
    owner.auth.mutation(api.groups.expulsions.expel, {
      groupId,
      personId: moderator.personId,
      operationId: crypto.randomUUID(),
    })
  ).rejects.toThrow('PROTECTED_GROUP_MANAGER');
  expect(
    await t.run(ctx =>
      ctx.db
        .query('communityExclusions')
        .withIndex('by_group_person', q =>
          q.eq('groupId', groupId).eq('personId', moderator.personId)
        )
        .collect()
    )
  ).toHaveLength(0);
  expect(
    await moderator.auth.query(api.groupEvents.queries.getCreationContext, {
      groupId,
    })
  ).toMatchObject({ canCreate: true });
});

it('rechecks a newly granted Group manager role before resuming coordinated cleanup', async () => {
  const { t, owner, moderator, groupId } = await fixture();
  await owner.auth.mutation(api.groupModeration.mutations.setGroupMemberRole, {
    groupId,
    personId: moderator.personId,
    role: 'MEMBER',
  });
  const excluded = await owner.auth.mutation(api.groups.expulsions.expel, {
    groupId,
    personId: moderator.personId,
    operationId: crypto.randomUUID(),
  });
  await owner.auth.mutation(api.groupModeration.mutations.setGroupMemberRole, {
    groupId,
    personId: moderator.personId,
    role: 'MODERATOR',
  });
  await expect(
    owner.auth.mutation(api.groups.expulsions.resume, {
      groupId,
      personId: moderator.personId,
      generation: excluded.generation,
      operationId: crypto.randomUUID(),
    })
  ).rejects.toThrow('PROTECTED_GROUP_MANAGER');
  expect(
    await t.run(ctx =>
      ctx.db
        .query('groupMemberships')
        .withIndex('by_groupId_and_personId', q =>
          q.eq('groupId', groupId).eq('personId', moderator.personId)
        )
        .unique()
    )
  ).toMatchObject({ role: 'MODERATOR' });
});
