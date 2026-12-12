import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'group-lifecycle-owner');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Reading Circle',
  });
  const event = await owner.auth.mutation(api.events.mutations.createEvent, {
    title: 'Reading night',
  });
  // Group creation is not exposed until all category access guards are ready.
  await t.run(async ctx => {
    const groupMembership = await ctx.db
      .query('groupMemberships')
      .withIndex('by_groupId_and_personId', q =>
        q.eq('groupId', groupId).eq('personId', owner.personId)
      )
      .unique();
    if (!groupMembership) throw new Error('Missing fixture Group owner');
    await ctx.db.patch(event.membershipId, {
      groupMembershipId: groupMembership._id,
    });
    await ctx.db.patch(event.eventId, { category: 'GROUP', groupId });
  });
  return { t, owner, groupId, event };
}

async function participationFixture() {
  const f = await fixture();
  const member = await createAuthAccount(f.t, 'history-member');
  const invite = await f.owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId: f.groupId, inviteePersonId: member.personId }
  );
  await member.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invite.inviteId,
  });
  await member.auth.mutation(api.events.mutations.joinDiscoverableEvent, {
    eventId: f.event.eventId,
  });
  return { ...f, member };
}

it.each(['undated', 'upcoming', 'ongoing'] as const)(
  'requires an %s Group Event to be resolved before deleting its owning Group',
  async state => {
    const f = await fixture();
    const now = Date.now();
    if (state !== 'undated')
      await f.t.run(ctx =>
        ctx.db.patch(f.event.eventId, {
          chosenDateTime: state === 'upcoming' ? now + 60_000 : now - 60_000,
          chosenEndDateTime: now + 120_000,
        })
      );
    await expect(
      f.owner.auth.mutation(api.groups.mutations.deleteGroup, {
        groupId: f.groupId,
      })
    ).rejects.toThrow('Resolve active Group Events');
    expect(
      (await f.t.run(ctx => ctx.db.get(f.event.eventId)))?.formerGroupName
    ).toBeUndefined();
    expect(
      await f.owner.auth.query(api.groups.queries.getGroup, {
        groupId: f.groupId,
      })
    ).toMatchObject({ name: 'Reading Circle', viewerRole: 'OWNER' });
  }
);

it('retains a completed Group Event on Group deletion and rejects reopening it', async () => {
  const f = await fixture();
  const outsider = await createAuthAccount(f.t, 'history-attribution-outsider');
  const before = await f.owner.auth.query(
    api.events.lifecycleOperations.getLifecycle,
    { eventId: f.event.eventId }
  );
  const completed = await f.owner.auth.mutation(
    api.events.lifecycleOperations.setLifecycle,
    {
      eventId: f.event.eventId,
      operationId: crypto.randomUUID(),
      expectedRevision: before.revision,
      action: 'complete',
    }
  );
  await f.owner.auth.mutation(api.groups.mutations.deleteGroup, {
    groupId: f.groupId,
  });
  expect(
    await f.owner.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toMatchObject({
    event: { _id: f.event.eventId, title: 'Reading night' },
    readOnly: true,
    formerGroupName: 'Reading Circle',
  });
  expect(
    await outsider.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
  expect(
    await f.owner.auth.query(api.groupEvents.queries.getEventContext, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
  await expect(
    f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
      eventId: f.event.eventId,
      operationId: crypto.randomUUID(),
      expectedRevision: completed.result.revision,
      action: 'reopen',
    })
  ).rejects.toThrow();
  await expect(
    f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
      eventId: f.event.eventId,
      operationId: crypto.randomUUID(),
      expectedRevision: completed.result.revision,
      action: 'reschedule',
      startsAt: Date.now() + 60_000,
      endsAt: Date.now() + 120_000,
    })
  ).rejects.toThrow();
});

it('allows Group deletion after the scheduled end while independent active Events stay independent', async () => {
  const f = await fixture();
  const now = Date.now();
  await f.t.run(ctx =>
    ctx.db.patch(f.event.eventId, {
      chosenDateTime: now - 120_000,
      chosenEndDateTime: now - 60_000,
    })
  );
  const independent = await f.owner.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Independent gathering', groupId: f.groupId }
  );
  await f.owner.auth.mutation(api.groups.mutations.deleteGroup, {
    groupId: f.groupId,
  });
  expect(
    await f.owner.auth.query(api.groups.queries.getGroup, {
      groupId: f.groupId,
    })
  ).toBeNull();
  expect(
    await f.owner.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toMatchObject({ event: { _id: f.event.eventId }, readOnly: true });
  expect(
    await f.owner.auth.query(api.events.lifecycleOperations.getLifecycle, {
      eventId: independent.eventId,
    })
  ).toMatchObject({ completed: false });
});

it('preserves completed-before-departure history without restoring participation after rejoin', async () => {
  const f = await participationFixture();
  const now = Date.now();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const lifecycle = await f.owner.auth.query(
    api.events.lifecycleOperations.getLifecycle,
    { eventId: f.event.eventId }
  );
  await f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
    eventId: f.event.eventId,
    operationId: crypto.randomUUID(),
    expectedRevision: lifecycle.revision,
    action: 'complete',
  });
  vi.setSystemTime(now + 1000);
  await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  expect(
    await f.member.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toMatchObject({ readOnly: true, event: { title: 'Reading night' } });
  const invitation = await f.owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId: f.groupId, inviteePersonId: f.member.personId }
  );
  await f.member.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invitation.inviteId,
  });
  expect(
    await f.member.auth.query(api.groupEvents.queries.getEventContext, {
      eventId: f.event.eventId,
    })
  ).toMatchObject({ membershipId: null, effectiveRole: null });
  await expect(
    f.member.auth.mutation(api.events.mutations.updateRSVP, {
      eventId: f.event.eventId,
      rsvpStatus: 'YES',
    })
  ).rejects.toThrow();
  expect(
    await f.t.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
});

it('never turns a retired active registration into history by completing later or rejoining', async () => {
  const f = await participationFixture();
  const now = Date.now();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  vi.setSystemTime(now + 1000);
  const lifecycle = await f.owner.auth.query(
    api.events.lifecycleOperations.getLifecycle,
    { eventId: f.event.eventId }
  );
  await f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
    eventId: f.event.eventId,
    operationId: crypto.randomUUID(),
    expectedRevision: lifecycle.revision,
    action: 'complete',
  });
  expect(
    await f.member.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
  const invitation = await f.owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId: f.groupId, inviteePersonId: f.member.personId }
  );
  await f.member.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invitation.inviteId,
  });
  expect(
    await f.member.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
});

it('requires a valid own Group membership stamp for the history projection', async () => {
  const f = await fixture();
  const lifecycle = await f.owner.auth.query(
    api.events.lifecycleOperations.getLifecycle,
    { eventId: f.event.eventId }
  );
  await f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
    eventId: f.event.eventId,
    operationId: crypto.randomUUID(),
    expectedRevision: lifecycle.revision,
    action: 'complete',
  });
  await f.t.run(ctx =>
    ctx.db.patch(f.event.membershipId, { groupMembershipId: undefined })
  );
  expect(
    await f.owner.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
});
