import { afterEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'owned-expulsion-owner');
  const member = await createAuthAccount(t, 'owned-expulsion-member');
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
  const create = (title: string) =>
    t.mutation(internal.groupEvents.creation.create, {
      personId: owner.personId,
      userId: owner.user._id,
      groupId,
      event: { title },
    });
  return { t, owner, member, groupId, create };
}

it('captures active owned Events and independent audiences once while preserving completed history', async () => {
  const { t, owner, member, groupId, create } = await fixture();
  const active = await create('Current Group plans');
  const completed = await create('Completed Group plans');
  const activeMember = await member.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId: active.eventId }
  );
  const completedMember = await member.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId: completed.eventId }
  );
  await t.run(ctx =>
    ctx.db.patch(completed.eventId, { completedAt: Date.now() - 1000 })
  );
  const independent = await owner.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Independent plans' }
  );
  await owner.auth.mutation(api.events.mutations.updateAdmissionPolicy, {
    eventId: independent.eventId,
    admissionPolicy: 'DIRECT',
  });
  await owner.auth.mutation(
    api.groupEventAudiences.mutations.shareEventWithGroup,
    { eventId: independent.eventId, groupId }
  );
  const independentMember = await member.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId: independent.eventId }
  );
  const excluded = await owner.auth.mutation(api.groups.expulsions.expel, {
    groupId,
    personId: member.personId,
    operationId: crypto.randomUUID(),
  });
  expect(new Set(excluded.events?.map(event => event.eventId))).toEqual(
    new Set([active.eventId, independent.eventId])
  );
  await expect(
    member.auth.query(api.events.queries.getEventLogistics, {
      eventId: active.eventId,
    })
  ).rejects.toThrow();
  const resumed = await owner.auth.mutation(api.groups.expulsions.resume, {
    groupId,
    personId: member.personId,
    generation: excluded.generation,
    operationId: crypto.randomUUID(),
  });
  expect(resumed.cleanup).toBe('complete');
  expect(await t.run(ctx => ctx.db.get(activeMember.membershipId))).toBeNull();
  expect(
    await t.run(ctx => ctx.db.get(independentMember.membershipId))
  ).toBeNull();
  expect(
    await t.run(ctx => ctx.db.get(completedMember.membershipId))
  ).not.toBeNull();
});

it('resumes bounded owned Event discovery before reporting complete cleanup', async () => {
  const { t, owner, member, groupId, create } = await fixture();
  const first = await create('First Group Event');
  await t.run(async ctx => {
    const base = await ctx.db.get(first.eventId);
    if (!base) throw new Error('Fixture Event missing');
    const {
      _id: ignoredId,
      _creationTime: ignoredCreationTime,
      ...event
    } = base;
    void ignoredId;
    void ignoredCreationTime;
    for (let index = 0; index < 204; index++)
      await ctx.db.insert('events', {
        ...event,
        title: `Group plans ${index}`,
        memberCount: 0,
      });
    await ctx.db.insert('groupEventAudiences', {
      eventId: first.eventId,
      groupId,
      sharedById: owner.personId,
      createdAt: Date.now(),
    });
  });
  const excluded = await owner.auth.mutation(api.groups.expulsions.expel, {
    groupId,
    personId: member.personId,
    operationId: crypto.randomUUID(),
  });
  expect(excluded.events).toHaveLength(100);
  const partial = await owner.auth.mutation(api.groups.expulsions.resume, {
    groupId,
    personId: member.personId,
    generation: excluded.generation,
    operationId: crypto.randomUUID(),
  });
  expect(partial.cleanup).toBe('pending');
  expect(partial.events).toHaveLength(200);
  const done = await owner.auth.mutation(api.groups.expulsions.resume, {
    groupId,
    personId: member.personId,
    generation: excluded.generation,
    operationId: crypto.randomUUID(),
  });
  expect(done.cleanup).toBe('complete');
  expect(done.events).toHaveLength(205);
  expect(new Set(done.events?.map(event => event.eventId)).size).toBe(205);
});
