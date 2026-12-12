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

const endpoints = [
  api.events.queries.getUserEvents,
  api.events.queries.getUserEventsAndInvites,
];

it.each(endpoints)(
  'keeps exactly one completed guest Event discoverable before and after retirement',
  async endpoint => {
    const f = await fixture();
    await complete(f);
    const query = () => f.guest.auth.query(endpoint, {});
    expect((await query()).events.map(item => item.event._id)).toEqual([
      f.event.eventId,
    ]);
    await f.disable();
    expect((await query()).events.map(item => item.event._id)).toEqual([
      f.event.eventId,
    ]);
    await f.t.finishAllScheduledFunctions(vi.runAllTimers);
    const cards = (await query()).events;
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      historyOnly: true,
      membership: { personId: f.guest.personId, rsvpStatus: 'YES' },
    });
    expect(
      await f.t.run(ctx => ctx.db.get(f.accepted.membershipId))
    ).toBeNull();
    const outsider = await createAuthAccount(f.t, 'past-outsider');
    expect((await outsider.auth.query(endpoint, {})).events).toEqual([]);
    await expect(
      f.guest.auth.mutation(api.events.mutations.updateRSVP, {
        eventId: f.event.eventId,
        rsvpStatus: 'MAYBE',
      })
    ).rejects.toThrow();
  }
);

it('deduplicates live completed attendance and its archived history', async () => {
  const f = await fixture();
  await complete(f);
  await f.disable();
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  await f.t.run(ctx =>
    ctx.db.insert('memberships', {
      eventId: f.event.eventId,
      personId: f.guest.personId,
      role: 'ATTENDEE',
      rsvpStatus: 'PENDING',
    })
  );
  const cards = await f.guest.auth.query(api.events.queries.getUserEvents, {});
  expect(cards.events).toHaveLength(1);
  expect(cards.events[0].membership.rsvpStatus).toBe('YES');
});

it.each(['reopen', 'ban'] as const)(
  'omits archived guest history after %s',
  async operation => {
    const f = await fixture();
    await complete(f);
    await f.disable();
    await f.t.finishAllScheduledFunctions(vi.runAllTimers);
    if (operation === 'ban')
      await f.t.run(ctx =>
        ctx.db.insert('eventBans', {
          eventId: f.event.eventId,
          personId: f.guest.personId,
          bannedById: f.owner.personId,
          bannedAt: Date.now(),
        })
      );
    else {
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
    }
    for (const endpoint of endpoints)
      expect((await f.guest.auth.query(endpoint, {})).events).toEqual([]);
  }
);

it('never discovers participation revoked while active when that Event later completes', async () => {
  const f = await fixture();
  await f.revoke();
  await complete(f);
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  for (const endpoint of endpoints)
    expect((await f.guest.auth.query(endpoint, {})).events).toEqual([]);
});

it('keeps completed Group participation discoverable after ordinary departure', async () => {
  const f = await fixture();
  const invitation = await f.owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId: f.groupId, inviteePersonId: f.guest.personId }
  );
  await f.guest.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invitation.inviteId,
  });
  await complete(f);
  await f.guest.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  for (const endpoint of endpoints) {
    const result = await f.guest.auth.query(endpoint, {});
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      historyOnly: true,
      membership: { rsvpStatus: 'YES' },
    });
  }
});
