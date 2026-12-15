import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

async function fixture() {
  const t = createTestInstance();
  registerBetterAuth(t);
  const manager = await createAuthAccount(t, 'guest-policy-manager');
  const outsider = await createAuthAccount(t, 'guest-policy-outsider');
  const groupId = await manager.auth.mutation(
    api.groups.mutations.createGroup,
    { name: 'Community' }
  );
  const { eventId } = await manager.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Private dinner' }
  );
  await t.run(ctx => ctx.db.patch(eventId, { category: 'GROUP', groupId }));
  const setPolicy = (enabled: boolean, confirmGuestRemoval?: boolean) =>
    t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
      eventId,
      personId: manager.personId,
      enabled,
      confirmGuestRemoval,
    });
  return { t, manager, outsider, groupId, eventId, setPolicy };
}

describe('Internal Group Event guest policy', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('requires disable confirmation and never reuses an earlier guest policy epoch', async () => {
    const { setPolicy } = await fixture();
    expect(await setPolicy(true)).toEqual({ enabled: true, epoch: 1 });
    expect(await setPolicy(true)).toEqual({ enabled: true, epoch: 1 });
    await expect(setPolicy(false)).rejects.toThrow('CONFIRMATION_REQUIRED');
    expect(await setPolicy(false, true)).toEqual({ enabled: false, epoch: 2 });
    expect(await setPolicy(false, true)).toEqual({ enabled: false, epoch: 2 });
    expect(await setPolicy(true)).toEqual({ enabled: true, epoch: 3 });
  });

  it('requires current Group management or current named Organizer participation', async () => {
    const { t, outsider, groupId, eventId } = await fixture();
    const update = () =>
      t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
        eventId,
        personId: outsider.personId,
        enabled: true,
      });
    await expect(update()).rejects.toThrow('FORBIDDEN');
    const groupMembershipId = await t.run(ctx =>
      ctx.db.insert('groupMemberships', {
        groupId,
        personId: outsider.personId,
        role: 'MEMBER',
        joinedAt: Date.now(),
      })
    );
    const membershipId = await t.run(ctx =>
      ctx.db.insert('memberships', {
        eventId,
        personId: outsider.personId,
        role: 'ORGANIZER',
        rsvpStatus: 'PENDING',
        groupMembershipId,
      })
    );
    expect(await update()).toEqual({ enabled: true, epoch: 1 });
    await t.run(ctx => ctx.db.patch(membershipId, { role: 'ATTENDEE' }));
    await expect(update()).rejects.toThrow('FORBIDDEN');
  });

  it('issues one recipient-bound token per operation and grants no attendance', async () => {
    const { t, manager, outsider, eventId, setPolicy } = await fixture();
    await setPolicy(true);
    const input = {
      eventId,
      personId: manager.personId,
      operationId: 'first-guest-invitation',
      email: outsider.user.email.toUpperCase(),
    };
    const [first, repeated] = await Promise.all([
      t.mutation(internal.invites.groupGuestInvitations.issue, input),
      t.mutation(internal.invites.groupGuestInvitations.issue, input),
    ]);
    expect(repeated).toEqual(first);
    expect(first).toMatchObject({ expiresAt: null });
    expect(first.token).toMatch(/^[0-9a-f-]{36}$/);
    expect(
      await t.mutation(internal.invites.groupGuestRecipients.bindForPerson, {
        personId: outsider.personId,
        token: first.token,
      })
    ).toEqual({ bound: true });
    await expect(
      outsider.auth.query(api.events.queries.getEventHeader, { eventId })
    ).rejects.toThrow();
    await expect(
      t.mutation(internal.invites.groupGuestInvitations.issue, {
        ...input,
        email: 'someone-else@example.com',
      })
    ).rejects.toThrow('IDEMPOTENCY_CONFLICT');
  });

  it('revokes only the selected Event invitation with current manager authority', async () => {
    const { t, manager, outsider, eventId, setPolicy } = await fixture();
    await setPolicy(true);
    const issued = await t.mutation(
      internal.invites.groupGuestInvitations.issue,
      {
        eventId,
        personId: manager.personId,
        operationId: 'revocable',
        email: outsider.user.email,
      }
    );
    const revoke = (personId: typeof manager.personId) =>
      t.mutation(internal.invites.groupGuestInvitations.revoke, {
        eventId,
        personId,
        inviteId: issued.inviteId,
      });
    await expect(revoke(outsider.personId)).rejects.toThrow('FORBIDDEN');
    expect(await revoke(manager.personId)).toEqual({ revoked: true });
    expect(await revoke(manager.personId)).toEqual({ revoked: true });
    expect(
      await t.mutation(internal.invites.groupGuestRecipients.bindForPerson, {
        personId: outsider.personId,
        token: issued.token,
      })
    ).toEqual({ bound: false });
  });

  it('requires a fresh invitation after departure even when all transitions share a timestamp', async () => {
    const { t, manager, outsider, groupId, eventId, setPolicy } =
      await fixture();
    await setPolicy(true);
    const offer = await manager.auth.mutation(
      api.groupInvites.mutations.sendGroupInvite,
      { groupId, inviteePersonId: outsider.personId }
    );
    await outsider.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
      inviteId: offer.inviteId,
    });
    const input = {
      eventId,
      personId: manager.personId,
      email: outsider.user.email,
    };
    const before = await t.mutation(
      internal.invites.groupGuestInvitations.issue,
      {
        ...input,
        operationId: 'before-departure',
      }
    );
    await outsider.auth.mutation(api.groupModeration.mutations.leaveGroup, {
      groupId,
    });
    expect(
      await t.mutation(internal.invites.groupGuestRecipients.bindForPerson, {
        personId: outsider.personId,
        token: before.token,
      })
    ).toEqual({ bound: false });
    const after = await t.mutation(
      internal.invites.groupGuestInvitations.issue,
      {
        ...input,
        operationId: 'after-departure',
      }
    );
    expect(
      await t.mutation(internal.invites.groupGuestRecipients.bindForPerson, {
        personId: outsider.personId,
        token: after.token,
      })
    ).toEqual({ bound: true });
  });

  it('does not resurrect an invitation after guests are disabled and re-enabled', async () => {
    const { t, manager, outsider, eventId, setPolicy } = await fixture();
    await setPolicy(true);
    const issued = await t.mutation(
      internal.invites.groupGuestInvitations.issue,
      {
        eventId,
        personId: manager.personId,
        email: outsider.user.email,
        operationId: 'old-policy',
      }
    );
    await setPolicy(false, true);
    await setPolicy(true);
    expect(
      await t.mutation(internal.invites.groupGuestRecipients.bindForPerson, {
        personId: outsider.personId,
        token: issued.token,
      })
    ).toEqual({ bound: false });
  });

  it('replays the original invitation after its optional expiry without issuing another token', async () => {
    const { t, manager, outsider, eventId, setPolicy } = await fixture();
    await setPolicy(true);
    const input = {
      eventId,
      personId: manager.personId,
      email: outsider.user.email,
      operationId: 'expiring',
      expiresAt: Date.now() + 1000,
    };
    const issued = await t.mutation(
      internal.invites.groupGuestInvitations.issue,
      input
    );
    vi.advanceTimersByTime(1000);
    expect(
      await t.mutation(internal.invites.groupGuestInvitations.issue, input)
    ).toEqual(issued);
    expect(
      await t.mutation(internal.invites.groupGuestRecipients.bindForPerson, {
        personId: outsider.personId,
        token: issued.token,
      })
    ).toEqual({ bound: false });
  });

  it.each(['explicit', 'scheduled'] as const)(
    'ends pending invitations at %s completion and rejects fresh issuance',
    async completion => {
      const { t, manager, outsider, eventId, setPolicy } = await fixture();
      await setPolicy(true);
      const input = {
        eventId,
        personId: manager.personId,
        email: outsider.user.email,
      };
      const issued = await t.mutation(
        internal.invites.groupGuestInvitations.issue,
        {
          ...input,
          operationId: 'before-completion',
        }
      );
      await t.run(ctx =>
        ctx.db.patch(
          eventId,
          completion === 'explicit'
            ? { completedAt: Date.now() }
            : {
                chosenDateTime: Date.now() - 1000,
                chosenEndDateTime: Date.now(),
              }
        )
      );
      expect(
        await t.mutation(internal.invites.groupGuestRecipients.bindForPerson, {
          personId: outsider.personId,
          token: issued.token,
        })
      ).toEqual({ bound: false });
      await expect(
        t.mutation(internal.invites.groupGuestInvitations.issue, {
          ...input,
          operationId: 'after-completion',
        })
      ).rejects.toThrow('FORBIDDEN');
    }
  );

  it.each(['Group ban', 'Event ban', 'community exclusion'] as const)(
    'rejects issuance and fresh binding after a %s',
    async restriction => {
      const { t, manager, outsider, groupId, eventId, setPolicy } =
        await fixture();
      await setPolicy(true);
      const input = {
        eventId,
        personId: manager.personId,
        email: outsider.user.email,
      };
      const issued = await t.mutation(
        internal.invites.groupGuestInvitations.issue,
        {
          ...input,
          operationId: 'before-restriction',
        }
      );
      if (restriction === 'Group ban')
        await manager.auth.mutation(
          api.groupModeration.mutations.banGroupPerson,
          {
            groupId,
            personId: outsider.personId,
          }
        );
      if (restriction === 'Event ban')
        await t.run(ctx =>
          ctx.db.insert('eventBans', {
            eventId,
            personId: outsider.personId,
            bannedById: manager.personId,
            bannedAt: Date.now(),
          })
        );
      if (restriction === 'community exclusion')
        await manager.auth.mutation(api.groups.expulsions.expel, {
          groupId,
          personId: outsider.personId,
          operationId: crypto.randomUUID(),
        });
      expect(
        await t.mutation(internal.invites.groupGuestRecipients.bindForPerson, {
          personId: outsider.personId,
          token: issued.token,
        })
      ).toEqual({ bound: false });
      await expect(
        t.mutation(internal.invites.groupGuestInvitations.issue, {
          ...input,
          operationId: 'after-restriction',
        })
      ).rejects.toThrow('FORBIDDEN');
    }
  );
});
