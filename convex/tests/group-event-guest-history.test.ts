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
  'retains authorized guest history at Group deletion with archived=%s',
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
    expect(result).toMatchObject({
      readOnly: true,
      formerGroupName: 'Readers',
    });
    await expect(
      f.guest.auth.query(api.events.queries.getEventHeader, {
        eventId: f.event.eventId,
      })
    ).rejects.toThrow();
  }
);

it('preserves denial from a Group ban after deleting its source moderation records', async () => {
  const f = await fixture();
  await complete(f);
  await f.owner.auth.mutation(api.groupModeration.mutations.banGroupPerson, {
    groupId: f.groupId,
    personId: f.guest.personId,
  });
  expect(
    await f.guest.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
  await f.owner.auth.mutation(api.groups.mutations.deleteGroup, {
    groupId: f.groupId,
  });
  expect(
    await f.guest.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
  expect(await f.t.run(ctx => ctx.db.query('groupBans').collect())).toEqual([]);
  expect(
    await f.t.run(ctx =>
      ctx.db
        .query('groupEventHistoryRestrictions')
        .withIndex('by_groupId_and_personId', q =>
          q.eq('groupId', f.groupId).eq('personId', f.guest.personId)
        )
        .unique()
    )
  ).toMatchObject({ groupBanActive: true });
});

it.each([0, 1])(
  'preserves coordinated exclusion generation at Group deletion for receipt generation %s',
  async receiptGeneration => {
    const f = await fixture();
    await complete(f);
    await f.t.run(async ctx => {
      await ctx.db.insert('communityExclusions', {
        groupId: f.groupId,
        personId: f.guest.personId,
        active: false,
        generation: 1,
        operationId: crypto.randomUUID(),
        eventIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        cleanup: 'complete',
        conflicts: [],
      });
      await ctx.db.patch(f.invitation.inviteId, {
        exclusionGeneration: receiptGeneration,
      });
    });
    const before = await f.guest.auth.query(
      api.groupEvents.queries.getEventHistory,
      { eventId: f.event.eventId }
    );
    await f.owner.auth.mutation(api.groups.mutations.deleteGroup, {
      groupId: f.groupId,
    });
    const after = await f.guest.auth.query(
      api.groupEvents.queries.getEventHistory,
      { eventId: f.event.eventId }
    );
    if (receiptGeneration === 1) {
      expect(before).toMatchObject({ readOnly: true });
      expect(after).toMatchObject({ readOnly: true });
    } else {
      expect(before).toBeNull();
      expect(after).toBeNull();
    }
  }
);

it('writes no history restrictions for a Group without owned completed Events', async () => {
  const f = await fixture();
  await f.owner.auth.mutation(api.events.mutations.deleteEvent, {
    eventId: f.event.eventId,
  });
  await f.owner.auth.mutation(api.groups.mutations.deleteGroup, {
    groupId: f.groupId,
  });
  expect(
    await f.t.run(ctx =>
      ctx.db.query('groupEventHistoryRestrictions').collect()
    )
  ).toEqual([]);
});

it('preserves a newly gated Group member denial when deletion removes onboarding configuration', async () => {
  const f = await fixture();
  const invite = await f.owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId: f.groupId, inviteePersonId: f.guest.personId }
  );
  await f.guest.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invite.inviteId,
  });
  await complete(f);
  await f.owner.auth.mutation(
    api.groupQuestionnaires.mutations.configureJoiningQuestionnaire,
    {
      groupId: f.groupId,
      enabled: true,
      requiredCompletion: true,
      questions: [
        {
          id: 'intro',
          label: 'Introduce yourself',
          type: 'SHORT_ANSWER',
          required: true,
        },
      ],
    }
  );
  expect(
    await f.guest.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
  await f.owner.auth.mutation(api.groups.mutations.deleteGroup, {
    groupId: f.groupId,
  });
  expect(
    await f.guest.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
});

it('does not infer a deletion grant for older Events without immutable deletion evidence', async () => {
  const f = await fixture();
  await complete(f);
  await f.owner.auth.mutation(api.groups.mutations.deleteGroup, {
    groupId: f.groupId,
  });
  await f.t.run(ctx =>
    ctx.db.patch(f.event.eventId, { groupDeletedAt: undefined })
  );
  expect(
    await f.guest.auth.query(api.groupEvents.queries.getEventHistory, {
      eventId: f.event.eventId,
    })
  ).toBeNull();
});

it('cleans restriction snapshots after the last owned Event using bounded pages even with Independent links', async () => {
  const f = await fixture();
  await complete(f);
  const second = await f.t.mutation(internal.groupEvents.creation.create, {
    personId: f.owner.personId,
    userId: f.owner.user._id,
    groupId: f.groupId,
    event: { title: 'Other completed Group Event' },
  });
  await f.t.run(async ctx => {
    await ctx.db.patch(second.eventId, { completedAt: Date.now() });
    for (let index = 0; index < 27; index++) {
      const personId = await ctx.db.insert('persons', {
        userId: `deleted-history-${index}`,
      });
      await ctx.db.insert('groupBans', {
        groupId: f.groupId,
        personId,
        active: true,
        bannedAt: Date.now(),
      });
      await ctx.db.insert('events', {
        title: `Independent ${index}`,
        category: 'INDEPENDENT',
        groupId: f.groupId,
        creatorId: f.owner.personId,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        timezone: 'UTC',
        potentialDateTimes: [],
      });
    }
  });
  await f.owner.auth.mutation(api.groups.mutations.deleteGroup, {
    groupId: f.groupId,
  });
  const { cascadeDeleteEventData } = await import('../lib/cascade');
  await f.t.run(ctx => cascadeDeleteEventData(ctx, f.event.eventId));
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(
    (
      await f.t.run(ctx =>
        ctx.db.query('groupEventHistoryRestrictions').collect()
      )
    ).length
  ).toBeGreaterThan(25);
  await f.t.run(ctx => cascadeDeleteEventData(ctx, second.eventId));
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(
    await f.t.run(ctx =>
      ctx.db.query('groupEventHistoryRestrictions').collect()
    )
  ).toEqual([]);
  expect(await f.t.run(ctx => ctx.db.query('events').collect())).toHaveLength(
    27
  );
});

it('removes a deleted account’s snapshots in bounded pages without touching other people', async () => {
  const f = await fixture();
  await complete(f);
  await f.owner.auth.mutation(api.groups.mutations.deleteGroup, {
    groupId: f.groupId,
  });
  await f.t.run(async ctx => {
    for (let index = 0; index < 27; index++) {
      const groupId = await ctx.db.insert('groups', {
        name: `Prior Group ${index}`,
        ownerId: f.owner.personId,
        memberCount: 1,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      await ctx.db.insert('groupEventHistoryRestrictions', {
        groupId,
        personId: f.guest.personId,
        exclusionGeneration: 1,
      });
    }
    const { removeModerationForPerson } = await import(
      '../groupModeration/cleanup'
    );
    await removeModerationForPerson(ctx, f.guest.personId);
    await ctx.db.delete(f.guest.personId);
  });
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  const rows = await f.t.run(ctx =>
    ctx.db.query('groupEventHistoryRestrictions').collect()
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].personId).toBe(f.owner.personId);
});
