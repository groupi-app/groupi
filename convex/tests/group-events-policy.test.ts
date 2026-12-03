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
