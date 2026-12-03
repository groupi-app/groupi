import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

async function fixture() {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'guest-retire-owner');
  const guest = await createAuthAccount(t, 'guest-retire-member');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Readers',
  });
  const event = await t.mutation(internal.groupEvents.creation.create, {
    personId: owner.personId,
    userId: owner.user._id,
    groupId,
    event: { title: 'Guest reading' },
  });
  await t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
    eventId: event.eventId,
    personId: owner.personId,
    enabled: true,
  });
  const invitation = await t.mutation(
    internal.invites.groupGuestInvitations.issue,
    {
      eventId: event.eventId,
      personId: owner.personId,
      email: guest.user.email,
      operationId: 'first-guest',
    }
  );
  const accepted = await t.mutation(
    internal.invites.groupGuestInvitations.accept,
    {
      personId: guest.personId,
      token: invitation.token,
    }
  );
  await guest.auth.mutation(api.events.mutations.updateRSVP, {
    eventId: event.eventId,
    rsvpStatus: 'YES',
  });
  const disable = () =>
    t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
      eventId: event.eventId,
      personId: owner.personId,
      enabled: false,
      confirmGuestRemoval: true,
    });
  const revoke = () =>
    t.mutation(internal.invites.groupGuestInvitations.revoke, {
      eventId: event.eventId,
      personId: owner.personId,
      inviteId: invitation.inviteId,
    });
  return {
    t,
    owner,
    guest,
    groupId,
    event,
    invitation,
    accepted,
    disable,
    revoke,
  };
}

async function complete(f: Awaited<ReturnType<typeof fixture>>) {
  const lifecycle = await f.owner.auth.query(
    api.events.lifecycleOperations.getLifecycle,
    { eventId: f.event.eventId }
  );
  return f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
    eventId: f.event.eventId,
    expectedRevision: lifecycle.revision,
    operationId: crypto.randomUUID(),
    action: 'complete',
  });
}

it.each(['disable', 'revoke'] as const)(
  'retains completed guest logistics before and after %s cleanup without restoring participation',
  async operation => {
    const f = await fixture();
    await complete(f);
    const history = () =>
      f.guest.auth.query(api.groupEvents.queries.getEventHistory, {
        eventId: f.event.eventId,
      });
    expect(await history()).toMatchObject({
      readOnly: true,
      event: { title: 'Guest reading' },
    });
    await f[operation]();
    expect(await history()).toMatchObject({ readOnly: true });
    await f.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await history()).toMatchObject({ readOnly: true });
    expect(
      await f.t.run(ctx => ctx.db.get(f.accepted.membershipId))
    ).toBeNull();
    await expect(
      f.guest.auth.mutation(api.events.mutations.updateRSVP, {
        eventId: f.event.eventId,
        rsvpStatus: 'YES',
      })
    ).rejects.toThrow();
    const outsider = await createAuthAccount(f.t, 'history-outsider');
    expect(
      await outsider.auth.query(api.groupEvents.queries.getEventHistory, {
        eventId: f.event.eventId,
      })
    ).toBeNull();
    expect(
      await f.t.query(api.groupEvents.queries.getEventHistory, {
        eventId: f.event.eventId,
      })
    ).toBeNull();
    const lifecycle = await f.owner.auth.query(
      api.events.lifecycleOperations.getLifecycle,
      { eventId: f.event.eventId }
    );
    await f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
      eventId: f.event.eventId,
      expectedRevision: lifecycle.revision,
      operationId: crypto.randomUUID(),
      action: 'reopen',
    });
    expect(await history()).toBeNull();
    await expect(
      f.guest.auth.query(api.events.queries.getEventHeader, {
        eventId: f.event.eventId,
      })
    ).rejects.toThrow();
  }
);

it('does not acquire historical access when an active guest is revoked before completion', async () => {
  const f = await fixture();
  await f.revoke();
  await complete(f);
  expect(
    await f.guest.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(
    await f.guest.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
});

it('denies archived guest logistics after an Event ban or account deletion', async () => {
  const f = await fixture();
  await complete(f);
  await f.revoke();
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  const banId = await f.t.run(ctx =>
    ctx.db.insert('eventBans', {
      eventId: f.event.eventId,
      personId: f.guest.personId,
      bannedById: f.owner.personId,
      bannedAt: Date.now(),
    })
  );
  expect(
    await f.guest.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
  await f.t.run(async ctx => {
    await ctx.db.delete(banId);
    await ctx.db.delete(f.guest.personId);
  });
  expect(
    await f.guest.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
});

it('requires the archived receipt to identify this exact guest and completed retirement', async () => {
  const f = await fixture();
  await complete(f);
  await f.revoke();
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  const history = () =>
    f.guest.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    });
  expect(await history()).toMatchObject({ readOnly: true });
  await f.t.run(ctx =>
    ctx.db.patch(f.invitation.inviteId, {
      recipientPersonId: f.owner.personId,
    })
  );
  expect(await history()).toBeNull();
  await f.t.run(ctx =>
    ctx.db.patch(f.invitation.inviteId, {
      recipientPersonId: f.guest.personId,
    })
  );
  const record = await f.t.run(ctx =>
    ctx.db
      .query('groupEventParticipationHistory')
      .withIndex('by_membershipId', q =>
        q.eq('membershipId', f.accepted.membershipId)
      )
      .unique()
  );
  if (!record?.guestRetirementId)
    throw new Error('Expected archived guest retirement');
  const retirementId = record.guestRetirementId;
  await f.t.run(ctx =>
    ctx.db.patch(retirementId, {
      completedAtInvalidation: false,
    })
  );
  expect(await history()).toBeNull();
});

it.each([false, true])(
  'keeps existing guest deletion authority with archived=%s',
  async archived => {
    const f = await fixture();
    await complete(f);
    expect(
      await f.guest.auth.query(api.groupEvents.queries.getEventHistory, {
        eventId: f.event.eventId,
      })
    ).toMatchObject({ readOnly: true });
    if (archived) {
      await f.revoke();
      await f.t.finishAllScheduledFunctions(vi.runAllTimers);
    }
    await f.owner.auth.mutation(api.groups.mutations.deleteGroup, {
      groupId: f.groupId,
    });
    const result = await f.guest.auth.query(
      api.groupEvents.queries.getEventHistory,
      {
        eventId: f.event.eventId,
      }
    );
    if (archived)
      expect(result).toMatchObject({
        readOnly: true,
        formerGroupName: 'Readers',
      });
    else expect(result).toBeNull();
  }
);
