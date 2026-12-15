import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'adapter-owner');
  const member = await createAuthAccount(t, 'adapter-member');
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
  return { t, owner, member, groupId };
}

it('creates an explicitly selected Group Event through the authenticated standard creation mutation', async () => {
  const { t, owner, groupId } = await fixture();
  const created = await owner.auth.mutation(api.events.mutations.createEvent, {
    category: 'GROUP',
    groupId,
    title: 'Community plans',
    visibility: 'PUBLIC',
  });
  expect(created.event).toMatchObject({
    category: 'GROUP',
    groupId,
    visibility: 'PRIVATE',
    admissionPolicy: 'DIRECT',
    allowExternalGuests: false,
    memberCount: 1,
  });
  expect(
    await owner.auth.query(api.groupEvents.queries.getEventContext, {
      eventId: created.eventId,
    })
  ).toMatchObject({
    effectiveRole: 'ORGANIZER',
    membershipId: created.membershipId,
  });
  const membership = await t.run(ctx => ctx.db.get(created.membershipId));
  const groupMembership = await t.run(ctx =>
    ctx.db
      .query('groupMemberships')
      .withIndex('by_groupId_and_personId', q =>
        q.eq('groupId', groupId).eq('personId', owner.personId)
      )
      .unique()
  );
  expect(membership).toMatchObject({
    personId: owner.personId,
    role: 'ORGANIZER',
    rsvpStatus: 'PENDING',
    groupMembershipId: groupMembership?._id,
  });
  expect(
    await t.run(ctx =>
      ctx.db
        .query('groupEventAudiences')
        .withIndex('by_eventId', q => q.eq('eventId', created.eventId))
        .collect()
    )
  ).toHaveLength(0);
});

it('keeps Independent creation and legacy Group sharing distinct from Group Event creation policy', async () => {
  const { t, owner, member, groupId } = await fixture();
  await owner.auth.mutation(
    api.groupEventAudiences.mutations.configureGroupEventSharing,
    { groupId, policy: 'MEMBERS' }
  );
  const defaultEvent = await member.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Independent plans', visibility: 'PUBLIC' }
  );
  const legacyShared = await member.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Legacy Group share', groupId }
  );
  const explicitIndependent = await member.auth.mutation(
    api.events.mutations.createEvent,
    { category: 'INDEPENDENT', title: 'Explicit independent share', groupId }
  );
  for (const result of [defaultEvent, legacyShared, explicitIndependent]) {
    expect(result.event?.category).toBeUndefined();
    expect(result.event?.groupId).toBeUndefined();
    expect(
      (await t.run(ctx => ctx.db.get(result.membershipId)))?.rsvpStatus
    ).toBe('YES');
  }
  expect(
    (
      await t.run(ctx =>
        ctx.db
          .query('groupEventAudiences')
          .withIndex('by_eventId', q => q.eq('eventId', legacyShared.eventId))
          .collect()
      )
    ).map(row => row.groupId)
  ).toEqual([groupId]);
  await expect(
    member.auth.mutation(api.events.mutations.createEvent, {
      category: 'GROUP',
      title: 'Restricted Group plans',
      groupId,
    })
  ).rejects.toThrow('creation permission');
  expect(await t.run(ctx => ctx.db.query('events').collect())).toHaveLength(3);
});

it('requires an owning Group and current creation eligibility before any write', async () => {
  const { t, owner, member, groupId } = await fixture();
  await expect(
    owner.auth.mutation(api.events.mutations.createEvent, {
      category: 'GROUP',
      title: 'Missing association',
    })
  ).rejects.toThrow('owning Group');
  await expect(
    t.mutation(api.events.mutations.createEvent, {
      category: 'GROUP',
      groupId,
      title: 'Signed out',
    })
  ).rejects.toThrow();
  expect(await t.run(ctx => ctx.db.query('events').collect())).toHaveLength(0);
  await owner.auth.mutation(api.groupEvents.mutations.setCreationPolicy, {
    groupId,
    policy: 'MEMBERS',
  });
  const allowed = await member.auth.mutation(api.events.mutations.createEvent, {
    category: 'GROUP',
    groupId,
    title: 'Allowed community plans',
  });
  expect(allowed.event?.category).toBe('GROUP');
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
    member.auth.mutation(api.events.mutations.createEvent, {
      category: 'GROUP',
      groupId,
      title: 'Needs onboarding',
    })
  ).rejects.toThrow();
  expect(await t.run(ctx => ctx.db.query('events').collect())).toHaveLength(1);
});
