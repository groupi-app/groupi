import { expect, it } from 'vitest';
import { api } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

async function fixture() {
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
      await f.owner.auth.query(api.groups.queries.getGroup, {
        groupId: f.groupId,
      })
    ).toMatchObject({ name: 'Reading Circle', viewerRole: 'OWNER' });
  }
);

it('retains a completed Group Event on Group deletion and rejects reopening it', async () => {
  const f = await fixture();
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
    await f.owner.auth.query(api.events.lifecycleOperations.getLifecycle, {
      eventId: f.event.eventId,
    })
  ).toMatchObject({ completed: true, revision: completed.result.revision });
  await expect(
    f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
      eventId: f.event.eventId,
      operationId: crypto.randomUUID(),
      expectedRevision: completed.result.revision,
      action: 'reopen',
    })
  ).rejects.toThrow('owning Group');
  await expect(
    f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
      eventId: f.event.eventId,
      operationId: crypto.randomUUID(),
      expectedRevision: completed.result.revision,
      action: 'reschedule',
      startsAt: Date.now() + 60_000,
      endsAt: Date.now() + 120_000,
    })
  ).rejects.toThrow('owning Group');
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
    await f.owner.auth.query(api.events.lifecycleOperations.getLifecycle, {
      eventId: f.event.eventId,
    })
  ).toMatchObject({ completed: true });
  expect(
    await f.owner.auth.query(api.events.lifecycleOperations.getLifecycle, {
      eventId: independent.eventId,
    })
  ).toMatchObject({ completed: false });
});
