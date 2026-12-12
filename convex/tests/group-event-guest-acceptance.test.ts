import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

async function fixture(expiresAt?: number, registerBeforeIssue = true) {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'guest-acceptance-owner');
  const recipientUsername = 'guest-acceptance-recipient';
  const existingRecipient = registerBeforeIssue
    ? await createAuthAccount(t, recipientUsername)
    : null;
  const outsider = await createAuthAccount(t, 'guest-acceptance-outsider');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Community',
  });
  const { eventId } = await t.mutation(internal.groupEvents.creation.create, {
    personId: owner.personId,
    userId: owner.user._id,
    groupId,
    event: { title: 'Group plans' },
  });
  await t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
    eventId,
    personId: owner.personId,
    enabled: true,
  });
  const invitation = await t.mutation(
    internal.invites.groupGuestInvitations.issue,
    {
      eventId,
      personId: owner.personId,
      email: `${recipientUsername}@example.com`,
      operationId: 'guest-entry',
      expiresAt,
    }
  );
  const recipient =
    existingRecipient ?? (await createAuthAccount(t, recipientUsername));
  const accept = (personId = recipient.personId) =>
    t.mutation(internal.invites.groupGuestInvitations.accept, {
      personId,
      token: invitation.token,
    });
  const header = () =>
    owner.auth.query(api.events.queries.getEventHeader, { eventId });
  return {
    t,
    owner,
    recipient,
    outsider,
    groupId,
    eventId,
    invitation,
    accept,
    header,
  };
}

describe('Internal verified Group guest admission', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('joins once as an Attendee with Pending RSVP and preserves later RSVP on retry', async () => {
    const f = await fixture();
    const [first, repeated] = await Promise.all([f.accept(), f.accept()]);
    expect(repeated).toEqual(first);
    expect(first).toMatchObject({
      eventId: f.eventId,
      role: 'ATTENDEE',
      rsvpStatus: 'PENDING',
    });
    expect((await f.header()).event.memberCount).toBe(2);
    const groupMembers = await f.owner.auth.query(
      api.groups.queries.listGroupMembers,
      {
        groupId: f.groupId,
        paginationOpts: { numItems: 20, cursor: null },
      }
    );
    expect(groupMembers.page.map(member => member.personId)).toEqual([
      f.owner.personId,
    ]);
    await f.recipient.auth.mutation(api.events.mutations.updateRSVP, {
      eventId: f.eventId,
      rsvpStatus: 'YES',
    });
    expect(await f.accept()).toMatchObject({
      membershipId: first.membershipId,
      rsvpStatus: 'YES',
    });
    const inbox = await f.owner.auth.query(
      api.notifications.queries.fetchNotificationsForPerson,
      {}
    );
    expect(
      inbox.notifications.filter(
        notification =>
          notification.eventId === f.eventId &&
          notification.type === 'USER_JOINED'
      )
    ).toHaveLength(1);
  });

  it('keeps denied and unverified recipients off the roster', async () => {
    const f = await fixture();
    await expect(f.accept(f.outsider.personId)).rejects.toThrow('FORBIDDEN');
    expect((await f.header()).event.memberCount).toBe(1);
    await f.t.mutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: 'user',
        where: [{ field: '_id', operator: 'eq', value: f.recipient.user._id }],
        update: { emailVerified: false },
      },
    });
    await expect(f.accept()).rejects.toThrow('FORBIDDEN');
    expect((await f.header()).event.memberCount).toBe(1);
  });

  it('rejects an expired pending invitation but preserves accepted participation after expiry', async () => {
    const expiry = Date.now() + 1000;
    const pending = await fixture(expiry);
    vi.setSystemTime(expiry);
    await expect(pending.accept()).rejects.toThrow('FORBIDDEN');
    expect((await pending.header()).event.memberCount).toBe(1);
    const accepted = await fixture(Date.now() + 1000);
    const first = await accepted.accept();
    await accepted.recipient.auth.mutation(api.events.mutations.updateRSVP, {
      eventId: accepted.eventId,
      rsvpStatus: 'MAYBE',
    });
    vi.setSystemTime(Date.now() + 2000);
    expect(await accepted.accept()).toMatchObject({
      membershipId: first.membershipId,
      rsvpStatus: 'MAYBE',
    });
    expect((await accepted.header()).event.memberCount).toBe(2);
    expect(
      await accepted.recipient.auth.query(api.events.queries.getEventHeader, {
        eventId: accepted.eventId,
      })
    ).toMatchObject({
      effectiveRole: 'ATTENDEE',
      userMembership: { rsvpStatus: 'MAYBE' },
    });
  });

  it.each(['disable', 'revoke'] as const)(
    'denies pending and accepted guest access after %s without restoring participation on retry',
    async action => {
      const pending = await fixture();
      const accepted = await fixture();
      await accepted.accept();
      for (const f of [pending, accepted]) {
        if (action === 'disable')
          await f.t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
            eventId: f.eventId,
            personId: f.owner.personId,
            enabled: false,
            confirmGuestRemoval: true,
          });
        else
          await f.t.mutation(internal.invites.groupGuestInvitations.revoke, {
            eventId: f.eventId,
            personId: f.owner.personId,
            inviteId: f.invitation.inviteId,
          });
        await expect(f.accept()).rejects.toThrow();
        expect((await f.header()).event.memberCount).toBe(1);
        await expect(
          f.recipient.auth.query(api.events.queries.getEventHeader, {
            eventId: f.eventId,
          })
        ).rejects.toThrow();
        await expect(
          f.recipient.auth.mutation(api.events.mutations.updateRSVP, {
            eventId: f.eventId,
            rsvpStatus: 'YES',
          })
        ).rejects.toThrow();
        if (action === 'disable') {
          await f.t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
            eventId: f.eventId,
            personId: f.owner.personId,
            enabled: true,
          });
          await expect(f.accept()).rejects.toThrow();
          expect((await f.header()).event.memberCount).toBe(1);
        }
      }
    }
  );

  it('keeps an accepted registration through a pending-invitation epoch change', async () => {
    const f = await fixture();
    const first = await f.accept();
    await f.recipient.auth.mutation(api.events.mutations.updateRSVP, {
      eventId: f.eventId,
      rsvpStatus: 'YES',
    });
    for (const action of ['complete', 'reopen'] as const) {
      const before = await f.owner.auth.query(
        api.events.lifecycleOperations.getLifecycle,
        { eventId: f.eventId }
      );
      await f.owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
        eventId: f.eventId,
        action,
        operationId: crypto.randomUUID(),
        expectedRevision: before.revision,
      });
    }
    expect((await f.header()).event.guestInvitationEpoch).toBe(1);
    expect(await f.accept()).toMatchObject({
      membershipId: first.membershipId,
      rsvpStatus: 'YES',
    });
    expect((await f.header()).event.memberCount).toBe(2);
  });

  it('requires stale registration cleanup before accepting a replacement guest grant', async () => {
    const f = await fixture();
    await f.accept();
    await f.t.mutation(internal.invites.groupGuestInvitations.revoke, {
      eventId: f.eventId,
      personId: f.owner.personId,
      inviteId: f.invitation.inviteId,
    });
    const replacement = await f.t.mutation(
      internal.invites.groupGuestInvitations.issue,
      {
        eventId: f.eventId,
        personId: f.owner.personId,
        email: f.recipient.user.email,
        operationId: 'replacement',
      }
    );
    await expect(
      f.t.mutation(internal.invites.groupGuestInvitations.accept, {
        personId: f.recipient.personId,
        token: replacement.token,
      })
    ).rejects.toThrow('CONFLICT');
    expect((await f.header()).event.memberCount).toBe(1);
  });

  it('keeps guest access scoped to the invited Event and supplies no Group or management role', async () => {
    const f = await fixture();
    const accepted = await f.accept();
    const other = await f.t.mutation(internal.groupEvents.creation.create, {
      personId: f.owner.personId,
      userId: f.owner.user._id,
      groupId: f.groupId,
      event: { title: 'Another private Event' },
    });
    await expect(
      f.recipient.auth.query(api.events.queries.getEventHeader, {
        eventId: other.eventId,
      })
    ).rejects.toThrow();
    await expect(
      f.recipient.auth.query(api.groups.queries.listGroupMembers, {
        groupId: f.groupId,
        paginationOpts: { numItems: 20, cursor: null },
      })
    ).rejects.toThrow();
    await expect(
      f.owner.auth.mutation(api.events.mutations.updateMemberRole, {
        membershipId: accepted.membershipId,
        newRole: 'MODERATOR',
      })
    ).rejects.toThrow('current Group participant');
    await expect(
      f.t.mutation(internal.invites.groupGuestInvitations.issue, {
        personId: f.recipient.personId,
        eventId: f.eventId,
        email: f.outsider.user.email,
        operationId: 'unauthorized-plus-one',
      })
    ).rejects.toThrow('FORBIDDEN');
  });

  it('admits a newly registered intended email recipient', async () => {
    const f = await fixture(undefined, false);
    expect(await f.accept()).toMatchObject({
      role: 'ATTENDEE',
      rsvpStatus: 'PENDING',
    });
    expect((await f.header()).event.memberCount).toBe(2);
  });

  it('does not restore accepted guest participation after exclusion and reinstatement', async () => {
    const f = await fixture();
    await f.accept();
    const excluded = await f.owner.auth.mutation(api.groups.expulsions.expel, {
      groupId: f.groupId,
      personId: f.recipient.personId,
      operationId: crypto.randomUUID(),
    });
    expect((await f.header()).event.memberCount).toBe(1);
    await expect(f.accept()).rejects.toThrow('INVITE_UNAVAILABLE');
    await f.owner.auth.mutation(api.groups.expulsions.resume, {
      groupId: f.groupId,
      personId: f.recipient.personId,
      generation: excluded.generation,
      operationId: crypto.randomUUID(),
    });
    await f.owner.auth.mutation(api.groups.expulsions.reinstate, {
      groupId: f.groupId,
      personId: f.recipient.personId,
      generation: excluded.generation,
      operationId: crypto.randomUUID(),
    });
    await expect(f.accept()).rejects.toThrow('INVITE_UNAVAILABLE');
    const fresh = await f.t.mutation(
      internal.invites.groupGuestInvitations.issue,
      {
        eventId: f.eventId,
        personId: f.owner.personId,
        email: f.recipient.user.email,
        operationId: 'after-reinstatement',
      }
    );
    expect(
      await f.t.mutation(internal.invites.groupGuestInvitations.accept, {
        personId: f.recipient.personId,
        token: fresh.token,
      })
    ).toMatchObject({ role: 'ATTENDEE', rsvpStatus: 'PENDING' });
    expect((await f.header()).event.memberCount).toBe(2);
  });

  it('does not restore a guest registration after joining, leaving and rejoining its Group', async () => {
    const f = await fixture();
    await f.accept();
    const joinGroup = async () => {
      const offer = await f.owner.auth.mutation(
        api.groupInvites.mutations.sendGroupInvite,
        {
          groupId: f.groupId,
          inviteePersonId: f.recipient.personId,
        }
      );
      await f.recipient.auth.mutation(
        api.groupInvites.mutations.acceptGroupInvite,
        { inviteId: offer.inviteId }
      );
    };
    await joinGroup();
    await f.recipient.auth.mutation(api.groupModeration.mutations.leaveGroup, {
      groupId: f.groupId,
    });
    expect((await f.header()).event.memberCount).toBe(1);
    await expect(f.accept()).rejects.toThrow('INVITE_UNAVAILABLE');
    await joinGroup();
    expect((await f.header()).event.memberCount).toBe(1);
    await expect(f.accept()).rejects.toThrow('INVITE_UNAVAILABLE');
  });

  it('acknowledges another invitation without replacing a current registration or its RSVP', async () => {
    const f = await fixture();
    const first = await f.accept();
    await f.recipient.auth.mutation(api.events.mutations.updateRSVP, {
      eventId: f.eventId,
      rsvpStatus: 'NO',
    });
    const second = await f.t.mutation(
      internal.invites.groupGuestInvitations.issue,
      {
        eventId: f.eventId,
        personId: f.owner.personId,
        email: f.recipient.user.email,
        operationId: 'second-invitation',
        expiresAt: Date.now() + 1000,
      }
    );
    const acceptSecond = () =>
      f.t.mutation(internal.invites.groupGuestInvitations.accept, {
        personId: f.recipient.personId,
        token: second.token,
      });
    expect(await acceptSecond()).toMatchObject({
      membershipId: first.membershipId,
      rsvpStatus: 'NO',
    });
    vi.setSystemTime(Date.now() + 2000);
    expect(await acceptSecond()).toMatchObject({
      membershipId: first.membershipId,
      rsvpStatus: 'NO',
    });
    expect((await f.header()).event.memberCount).toBe(2);
  });

  it('requires current Group onboarding and retains its membership authority when guests are disabled', async () => {
    const f = await fixture();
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
    const offer = await f.owner.auth.mutation(
      api.groupInvites.mutations.sendGroupInvite,
      {
        groupId: f.groupId,
        inviteePersonId: f.recipient.personId,
      }
    );
    await f.recipient.auth.mutation(
      api.groupInvites.mutations.acceptGroupInvite,
      { inviteId: offer.inviteId }
    );
    await expect(f.accept()).rejects.toThrow('FORBIDDEN');
    expect((await f.header()).event.memberCount).toBe(1);
    const form = await f.recipient.auth.query(
      api.groupQuestionnaires.queries.getJoiningQuestionnaire,
      { groupId: f.groupId }
    );
    await f.recipient.auth.mutation(
      api.groupQuestionnaires.mutations.submitJoiningQuestionnaire,
      {
        groupId: f.groupId,
        version: form.version,
        answers: { intro: 'Hello' },
      }
    );
    const admitted = await f.accept();
    await f.t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
      eventId: f.eventId,
      personId: f.owner.personId,
      enabled: false,
      confirmGuestRemoval: true,
    });
    expect(await f.accept()).toMatchObject({
      membershipId: admitted.membershipId,
      rsvpStatus: 'PENDING',
    });
    expect((await f.header()).event.memberCount).toBe(2);
  });

  it('requires a fresh named invitation after explicitly leaving the Event', async () => {
    const f = await fixture();
    const first = await f.accept();
    await f.recipient.auth.mutation(api.events.mutations.leaveEvent, {
      eventId: f.eventId,
    });
    expect((await f.header()).event.memberCount).toBe(1);
    await expect(f.accept()).rejects.toThrow('INVITE_UNAVAILABLE');
    const fresh = await f.t.mutation(
      internal.invites.groupGuestInvitations.issue,
      {
        eventId: f.eventId,
        personId: f.owner.personId,
        email: f.recipient.user.email,
        operationId: 'after-leave',
      }
    );
    const next = await f.t.mutation(
      internal.invites.groupGuestInvitations.accept,
      {
        personId: f.recipient.personId,
        token: fresh.token,
      }
    );
    expect(next.membershipId).not.toBe(first.membershipId);
    expect(next).toMatchObject({ role: 'ATTENDEE', rsvpStatus: 'PENDING' });
  });
});
