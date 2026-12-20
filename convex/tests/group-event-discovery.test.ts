import { afterEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'owned-discovery-owner');
  const member = await createAuthAccount(t, 'owned-discovery-member');
  const outsider = await createAuthAccount(t, 'owned-discovery-outsider');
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
  const create = (title: string) =>
    t.mutation(internal.groupEvents.creation.create, {
      personId: owner.personId,
      userId: owner.user._id,
      groupId,
      event: { title },
    });
  return { t, owner, member, outsider, groupId, create };
}

it('discovers owning Group Events without joining or recording an RSVP', async () => {
  const { owner, member, outsider, groupId, create } = await fixture();
  const { eventId } = await create('Book club');
  const page = await member.auth.query(
    api.groupEvents.discovery.listOwnedGroupEvents,
    { groupId, paginationOpts: { numItems: 10, cursor: null } }
  );
  expect(page.page).toHaveLength(1);
  expect(page.page[0]).toMatchObject({
    event: { _id: eventId, title: 'Book club', visibility: 'PRIVATE' },
    entryAction: 'JOIN',
  });
  expect(
    await member.auth.query(api.groupEvents.queries.getEventContext, {
      eventId,
    })
  ).toMatchObject({ membershipId: null, effectiveRole: null });
  await expect(
    outsider.auth.query(api.groupEvents.discovery.listOwnedGroupEvents, {
      groupId,
      paginationOpts: { numItems: 10, cursor: null },
    })
  ).rejects.toThrow();
  expect(
    (
      await owner.auth.query(api.groupEvents.discovery.listOwnedGroupEvents, {
        groupId,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page[0].entryAction
  ).toBe('MEMBER');
});

it('gates ordinary onboarding and omits a banned Event without hiding other eligible plans', async () => {
  const { t, owner, member, groupId, create } = await fixture();
  const banned = await create('Unavailable');
  const available = await create('Available');
  await t.run(async ctx => {
    await ctx.db.insert('eventBans', {
      eventId: banned.eventId,
      personId: member.personId,
      bannedById: owner.personId,
      bannedAt: Date.now(),
    });
  });
  expect(
    (
      await member.auth.query(api.groupEvents.discovery.listOwnedGroupEvents, {
        groupId,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page.map(item => item.event._id)
  ).toEqual([available.eventId]);
  await owner.auth.mutation(
    api.groupQuestionnaires.mutations.configureJoiningQuestionnaire,
    {
      groupId,
      enabled: true,
      requiredCompletion: true,
      questions: [
        { id: 'why', label: 'Why?', type: 'SHORT_ANSWER', required: true },
      ],
    }
  );
  await expect(
    member.auth.query(api.groupEvents.discovery.listOwnedGroupEvents, {
      groupId,
      paginationOpts: { numItems: 10, cursor: null },
    })
  ).rejects.toThrow();
});

it('paginates only owning current Events and preserves Independent sharing', async () => {
  const { t, owner, member, groupId, create } = await fixture();
  const first = await create('First current');
  const completed = await create('Completed');
  const last = await create('Last current');
  await t.run(async ctx => {
    await ctx.db.patch(completed.eventId, { completedAt: Date.now() - 1 });
  });
  const independent = await owner.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Independent shared plan', groupId }
  );
  const titles: string[] = [];
  let cursor: string | null = null;
  let isDone = false;
  let pages = 0;
  while (!isDone && pages < 5) {
    const result = await member.auth.query(
      api.groupEvents.discovery.listOwnedGroupEvents,
      { groupId, paginationOpts: { numItems: 1, cursor } }
    );
    titles.push(...result.page.map(item => item.event.title));
    cursor = result.continueCursor;
    isDone = result.isDone;
    pages++;
  }
  expect(isDone).toBe(true);
  expect(titles).toEqual(['Last current', 'First current']);
  expect(first.eventId).not.toBe(last.eventId);
  expect(
    (
      await member.auth.query(
        api.groupEventAudiences.queries.listGroupSharedEvents,
        { groupId, paginationOpts: { numItems: 10, cursor: null } }
      )
    ).page.map(item => item.event._id)
  ).toContain(independent.eventId);
  await expect(
    t.query(api.groupEvents.discovery.listOwnedGroupEvents, {
      groupId,
      paginationOpts: { numItems: 10, cursor: null },
    })
  ).rejects.toThrow();
});
