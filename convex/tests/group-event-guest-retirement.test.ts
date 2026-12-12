import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { canReadGroupEventHistory } from '../groupEvents/access';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

async function fixture(groupMember = false) {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'guest-retire-owner');
  const guest = await createAuthAccount(t, 'guest-retire-member');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Readers',
  });
  if (groupMember) {
    const invite = await owner.auth.mutation(
      api.groupInvites.mutations.sendGroupInvite,
      { groupId, inviteePersonId: guest.personId }
    );
    await guest.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
      inviteId: invite.inviteId,
    });
  }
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

it.each(['disable', 'revoke'] as const)(
  'archives and physically retires the exact accepted guest after %s',
  async operation => {
    const f = await fixture();
    await f[operation]();
    await expect(
      f.guest.auth.query(api.events.queries.getEventHeader, {
        eventId: f.event.eventId,
      })
    ).rejects.toThrow();
    await f.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(
      await f.t.run(ctx => ctx.db.get(f.accepted.membershipId))
    ).toBeNull();
    const records = await f.t.run(ctx =>
      ctx.db.query('groupEventParticipationHistory').collect()
    );
    expect(records).toMatchObject([
      {
        membershipId: f.accepted.membershipId,
        guestInviteId: f.invitation.inviteId,
        rsvpStatus: 'YES',
        disposition: 'ACTIVE',
      },
    ]);
    const jobs = await f.t.run(ctx =>
      ctx.db.query('groupEventGuestRetirements').collect()
    );
    expect(jobs).toMatchObject([{ cleanup: 'COMPLETE' }]);
    await f[operation]();
    await f.t.mutation(internal.groupEvents.guestRetirement.run, {
      retirementId: jobs[0]._id,
    });
    expect(
      await f.t.run(ctx =>
        ctx.db.query('groupEventParticipationHistory').collect()
      )
    ).toHaveLength(1);
  }
);

it.each(['disable', 'revoke'] as const)(
  'preserves current stamped Group participation after guest %s',
  async operation => {
    const f = await fixture(true);
    await f[operation]();
    await f.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(
      await f.t.run(ctx => ctx.db.get(f.accepted.membershipId))
    ).toMatchObject({
      rsvpStatus: 'YES',
    });
    expect(
      (
        await f.guest.auth.query(api.events.queries.getEventHeader, {
          eventId: f.event.eventId,
        })
      ).userMembership?._id
    ).toBe(f.accepted.membershipId);
    expect(
      await f.t.run(ctx =>
        ctx.db.query('groupEventParticipationHistory').collect()
      )
    ).toEqual([]);
  }
);

it('archives completed guest history and permits only a fresh invitation after reopening', async () => {
  const f = await fixture();
  await f.guest.auth.mutation(api.events.mutations.updateRSVP, {
    eventId: f.event.eventId,
    rsvpStatus: 'YES',
    rsvpNote: 'Historical attendance note',
  });
  const availabilityId = await f.t.run(async ctx => {
    const dateId = await ctx.db.insert('potentialDateTimes', {
      eventId: f.event.eventId,
      dateTime: Date.now() + 60_000,
    });
    return ctx.db.insert('availabilities', {
      membershipId: f.accepted.membershipId,
      potentialDateTimeId: dateId,
      status: 'MAYBE',
      note: 'Historical availability note',
    });
  });
  const lifecycle = await f.owner.auth.query(
    api.events.lifecycleOperations.getLifecycle,
    {
      eventId: f.event.eventId,
    }
  );
  const completed = await f.owner.auth.mutation(
    api.events.lifecycleOperations.setLifecycle,
    {
      eventId: f.event.eventId,
      expectedRevision: lifecycle.revision,
      operationId: crypto.randomUUID(),
      action: 'complete',
    }
  );
  await f.revoke();
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(
    await f.t.run(ctx =>
      ctx.db.query('groupEventParticipationHistory').collect()
    )
  ).toMatchObject([
    {
      disposition: 'COMPLETED',
      rsvpStatus: 'YES',
      rsvpNote: 'Historical attendance note',
    },
  ]);
  expect(await f.t.run(ctx => ctx.db.get(availabilityId))).toMatchObject({
    membershipId: f.accepted.membershipId,
    status: 'MAYBE',
    note: 'Historical availability note',
  });
  await f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
    eventId: f.event.eventId,
    expectedRevision: completed.result.revision,
    operationId: crypto.randomUUID(),
    action: 'reopen',
  });
  await expect(
    f.t.mutation(internal.invites.groupGuestInvitations.accept, {
      personId: f.guest.personId,
      token: f.invitation.token,
    })
  ).rejects.toThrow();
  const fresh = await f.t.mutation(
    internal.invites.groupGuestInvitations.issue,
    {
      eventId: f.event.eventId,
      personId: f.owner.personId,
      email: f.guest.user.email,
      operationId: 'fresh-after-reopen',
    }
  );
  const accepted = await f.t.mutation(
    internal.invites.groupGuestInvitations.accept,
    {
      personId: f.guest.personId,
      token: fresh.token,
    }
  );
  expect(accepted).toMatchObject({ role: 'ATTENDEE', rsvpStatus: 'PENDING' });
  expect(accepted.membershipId).not.toBe(f.accepted.membershipId);
  expect(
    await f.t.run(ctx => ctx.db.get(accepted.membershipId))
  ).not.toHaveProperty('rsvpNote');
  expect(
    await f.t.run(ctx =>
      ctx.db
        .query('availabilities')
        .withIndex('by_membership', q =>
          q.eq('membershipId', accepted.membershipId)
        )
        .collect()
    )
  ).toEqual([]);
  await f.owner.auth.mutation(api.events.mutations.deleteEvent, {
    eventId: f.event.eventId,
  });
  expect(await f.t.run(ctx => ctx.db.get(availabilityId))).toBeNull();
});

it('never relabels an active retirement as completed when completion commits later at the same clock time', async () => {
  const f = await fixture();
  await f.revoke();
  const lifecycle = await f.owner.auth.query(
    api.events.lifecycleOperations.getLifecycle,
    {
      eventId: f.event.eventId,
    }
  );
  await f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
    eventId: f.event.eventId,
    expectedRevision: lifecycle.revision,
    operationId: crypto.randomUUID(),
    action: 'complete',
  });
  await f.disable();
  const policyJob = await f.t.run(ctx =>
    ctx.db
      .query('groupEventGuestRetirements')
      .withIndex('by_eventId_and_kind_and_policyEpoch', q =>
        q
          .eq('eventId', f.event.eventId)
          .eq('kind', 'DISABLED')
          .eq('policyEpoch', 1)
      )
      .unique()
  );
  if (!policyJob) throw new Error('Missing disabled-epoch cleanup');
  await f.t.mutation(internal.groupEvents.guestRetirement.run, {
    retirementId: policyJob._id,
  });
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(
    await f.t.run(ctx =>
      ctx.db.query('groupEventParticipationHistory').collect()
    )
  ).toMatchObject([{ disposition: 'ACTIVE' }]);
});

it('retires an old disabled epoch in bounded pages while preserving Group members and re-enabled fresh guests', async () => {
  const f = await fixture(true);
  const guests = [];
  for (let index = 0; index < 12; index++) {
    const person = await createAuthAccount(f.t, `outside-guest-${index}`);
    const invitation = await f.t.mutation(
      internal.invites.groupGuestInvitations.issue,
      {
        eventId: f.event.eventId,
        personId: f.owner.personId,
        email: person.user.email,
        operationId: `outside-${index}`,
      }
    );
    const accepted = await f.t.mutation(
      internal.invites.groupGuestInvitations.accept,
      {
        personId: person.personId,
        token: invitation.token,
      }
    );
    guests.push({ person, invitation, accepted });
  }
  await f.disable();
  await f.disable();
  const jobs = await f.t.run(ctx =>
    ctx.db.query('groupEventGuestRetirements').collect()
  );
  expect(jobs).toHaveLength(1);
  await f.t.mutation(internal.groupEvents.guestRetirement.run, {
    retirementId: jobs[0]._id,
  });
  expect(await f.t.run(ctx => ctx.db.get(jobs[0]._id))).toMatchObject({
    cleanup: 'PENDING',
  });
  const [retired] = await f.t.run(ctx =>
    ctx.db.query('groupEventParticipationHistory').collect()
  );
  const chosen = guests.find(
    guest => guest.accepted.membershipId === retired.membershipId
  );
  if (!chosen) throw new Error('Expected a retired outside guest');
  await f.t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
    eventId: f.event.eventId,
    personId: f.owner.personId,
    enabled: true,
  });
  const fresh = await f.t.mutation(
    internal.invites.groupGuestInvitations.issue,
    {
      eventId: f.event.eventId,
      personId: f.owner.personId,
      email: chosen.person.user.email,
      operationId: 'new-epoch-guest',
    }
  );
  const accepted = await f.t.mutation(
    internal.invites.groupGuestInvitations.accept,
    {
      personId: chosen.person.personId,
      token: fresh.token,
    }
  );
  await f.t.mutation(internal.invites.groupGuestInvitations.revoke, {
    eventId: f.event.eventId,
    personId: f.owner.personId,
    inviteId: chosen.invitation.inviteId,
  });
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  await f.t.mutation(internal.groupEvents.guestRetirement.run, {
    retirementId: jobs[0]._id,
  });
  expect(await f.t.run(ctx => ctx.db.get(accepted.membershipId))).toMatchObject(
    {
      groupGuestInviteId: fresh.inviteId,
      rsvpStatus: 'PENDING',
    }
  );
  expect(
    await f.t.run(ctx => ctx.db.get(f.accepted.membershipId))
  ).not.toBeNull();
  expect(
    await f.t.run(ctx =>
      ctx.db.query('groupEventParticipationHistory').collect()
    )
  ).toHaveLength(12);
  expect(
    await f.t.run(ctx => ctx.db.query('groupEventGuestRetirements').collect())
  ).toHaveLength(1);
  expect(
    (
      await f.owner.auth.query(api.events.queries.getEventHeader, {
        eventId: f.event.eventId,
      })
    ).event.memberCount
  ).toBe(3);
});

it('deletes only the selected Event guest receipts, archives and jobs and ignores a stale callback', async () => {
  const f = await fixture();
  await f.revoke();
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  const other = await f.t.mutation(internal.groupEvents.creation.create, {
    personId: f.owner.personId,
    userId: f.owner.user._id,
    groupId: f.groupId,
    event: { title: 'Other Event' },
  });
  await f.t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
    eventId: other.eventId,
    personId: f.owner.personId,
    enabled: true,
  });
  const invitation = await f.t.mutation(
    internal.invites.groupGuestInvitations.issue,
    {
      eventId: other.eventId,
      personId: f.owner.personId,
      email: f.guest.user.email,
      operationId: 'other-event-guest',
    }
  );
  await f.t.mutation(internal.invites.groupGuestInvitations.accept, {
    personId: f.guest.personId,
    token: invitation.token,
  });
  await f.t.mutation(internal.invites.groupGuestInvitations.revoke, {
    eventId: other.eventId,
    personId: f.owner.personId,
    inviteId: invitation.inviteId,
  });
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  const job = await f.t.run(ctx =>
    ctx.db
      .query('groupEventGuestRetirements')
      .withIndex('by_eventId', q => q.eq('eventId', f.event.eventId))
      .unique()
  );
  if (!job) throw new Error('Missing retired guest job');
  await f.owner.auth.mutation(api.events.mutations.deleteEvent, {
    eventId: f.event.eventId,
  });
  await f.t.mutation(internal.groupEvents.guestRetirement.run, {
    retirementId: job._id,
  });
  const remaining = await f.t.run(async ctx => ({
    receipts: await ctx.db.query('groupEventGuestInvites').collect(),
    history: await ctx.db.query('groupEventParticipationHistory').collect(),
    jobs: await ctx.db.query('groupEventGuestRetirements').collect(),
  }));
  expect(remaining.receipts.map(record => record.eventId)).toEqual([
    other.eventId,
  ]);
  expect(remaining.history.map(record => record.eventId)).toEqual([
    other.eventId,
  ]);
  expect(remaining.jobs.map(record => record.eventId)).toEqual([other.eventId]);
});

it('defers to the Group departure history after Group-backed guest participation completes', async () => {
  const f = await fixture(true);
  await f.revoke();
  const lifecycle = await f.owner.auth.query(
    api.events.lifecycleOperations.getLifecycle,
    {
      eventId: f.event.eventId,
    }
  );
  await f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
    eventId: f.event.eventId,
    expectedRevision: lifecycle.revision,
    operationId: crypto.randomUUID(),
    action: 'complete',
  });
  await f.guest.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  await f.disable();
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(
    await f.guest.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toMatchObject({ readOnly: true });
  expect(
    await f.t.run(ctx => ctx.db.get(f.accepted.membershipId))
  ).not.toBeNull();
});

async function joinOwningGroup(f: Awaited<ReturnType<typeof fixture>>) {
  const invite = await f.owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    {
      groupId: f.groupId,
      inviteePersonId: f.guest.personId,
    }
  );
  await f.guest.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invite.inviteId,
  });
}

it.each(['disable', 'revoke'] as const)(
  'preserves accepted guest RSVP when Group admission precedes %s in the same clock tick',
  async operation => {
    const f = await fixture();
    await joinOwningGroup(f);
    await f[operation]();
    const header = await f.guest.auth.query(api.events.queries.getEventHeader, {
      eventId: f.event.eventId,
    });
    expect(header).toBeTruthy();
    await f.t.finishAllScheduledFunctions(vi.runAllTimers);
    const registration = await f.t.run(ctx =>
      ctx.db.get(f.accepted.membershipId)
    );
    expect(registration?.rsvpStatus).toBe('YES');
    expect(registration?.groupMembershipId).toBeDefined();
  }
);

it.each(['disable', 'revoke'] as const)(
  'does not revive a guest RSVP when Group admission follows %s in the same clock tick',
  async operation => {
    const f = await fixture();
    await f[operation]();
    await joinOwningGroup(f);
    await f.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(
      await f.t.run(ctx => ctx.db.get(f.accepted.membershipId))
    ).toBeNull();
  }
);

it('retires a guest who joins and leaves the Group before bridge stamping, and never revives RSVP on rejoin', async () => {
  const f = await fixture();
  await joinOwningGroup(f);
  await f.guest.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  await joinOwningGroup(f);
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await f.t.run(ctx => ctx.db.get(f.accepted.membershipId))).toBeNull();
});

it('keeps the prior RSVP while required Group onboarding pauses a newly admitted guest', async () => {
  const f = await fixture();
  await f.owner.auth.mutation(
    api.groupQuestionnaires.mutations.configureJoiningQuestionnaire,
    {
      groupId: f.groupId,
      enabled: true,
      requiredCompletion: true,
      questions: [
        { id: 'why', label: 'Why?', type: 'SHORT_ANSWER', required: true },
      ],
    }
  );
  await joinOwningGroup(f);
  await f.disable();
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(
    (await f.t.run(ctx => ctx.db.get(f.accepted.membershipId)))?.rsvpStatus
  ).toBe('YES');
  await expect(
    f.guest.auth.query(api.events.queries.getEventHeader, {
      eventId: f.event.eventId,
    })
  ).rejects.toThrow();
  await f.owner.auth.mutation(
    api.groupQuestionnaires.mutations.configureJoiningQuestionnaire,
    {
      groupId: f.groupId,
      enabled: false,
      questions: [],
    }
  );
  expect(
    await f.guest.auth.query(api.events.queries.getEventHeader, {
      eventId: f.event.eventId,
    })
  ).toBeTruthy();
  expect(
    (await f.t.run(ctx => ctx.db.get(f.accepted.membershipId)))?.rsvpStatus
  ).toBe('YES');
});

it('preserves completed history when an admitted guest departs before bridge stamping', async () => {
  const f = await fixture();
  await joinOwningGroup(f);
  await f.t.run(ctx =>
    ctx.db.patch(f.event.eventId, { completedAt: Date.now() - 1 })
  );
  await f.guest.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId: f.groupId,
  });
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  const registration = await f.t.run(ctx =>
    ctx.db.get(f.accepted.membershipId)
  );
  expect(registration?.rsvpStatus).toBe('YES');
  expect(registration?.groupMembershipId).toBeDefined();
  expect(
    await f.t.run(async ctx => {
      const event = await ctx.db.get(f.event.eventId);
      if (!event) throw new Error('Fixture Event missing.');
      return canReadGroupEventHistory(ctx, event, f.guest.personId);
    })
  ).toBe(true);
});

it.each(['remove', 'ban'] as const)(
  'prevents guest RSVP resurrection after Group %s before bridge stamping',
  async operation => {
    const f = await fixture();
    await joinOwningGroup(f);
    if (operation === 'remove')
      await f.owner.auth.mutation(
        api.groupModeration.mutations.removeGroupMember,
        { groupId: f.groupId, personId: f.guest.personId }
      );
    else
      await f.owner.auth.mutation(
        api.groupModeration.mutations.banGroupPerson,
        { groupId: f.groupId, personId: f.guest.personId }
      );
    await f.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(
      await f.t.run(ctx => ctx.db.get(f.accepted.membershipId))
    ).toBeNull();
  }
);

it('schedules no guest bridge for ordinary Group admission without an existing guest registration', async () => {
  const f = await fixture(true);
  const jobs = await f.t.run(ctx =>
    ctx.db.system.query('_scheduled_functions').collect()
  );
  expect(jobs.filter(job => job.name.includes('admissionBridge'))).toHaveLength(
    0
  );
});

it('scans only guest receipts when an admitted guest has many Independent Event registrations', async () => {
  const f = await fixture();
  await f.t.run(async ctx => {
    for (let index = 0; index < 21; index++) {
      const eventId = await ctx.db.insert('events', {
        title: `Independent ${index}`,
        potentialDateTimes: [],
        creatorId: f.owner.personId,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        timezone: 'UTC',
      });
      await ctx.db.insert('memberships', {
        eventId,
        personId: f.guest.personId,
        role: 'ATTENDEE',
        rsvpStatus: 'YES',
      });
    }
  });
  await joinOwningGroup(f);
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  const jobs = await f.t.run(ctx =>
    ctx.db.system.query('_scheduled_functions').collect()
  );
  expect(jobs.filter(job => job.name.includes('admissionBridge'))).toHaveLength(
    1
  );
  expect(
    (await f.t.run(ctx => ctx.db.get(f.accepted.membershipId)))?.rsvpStatus
  ).toBe('YES');
});
