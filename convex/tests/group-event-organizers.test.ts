import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

const offer = api.groupEvents.organizerMutations.offer;
const respond = api.groupEvents.organizerMutations.respond;
const revoke = api.groupEvents.organizerMutations.revoke;
const resign = api.groupEvents.organizerMutations.resign;
const getOffer = api.groupEvents.organizerQueries.getOffer;

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'organizer-group-owner');
  const participant = await createAuthAccount(t, 'organizer-participant');
  const other = await createAuthAccount(t, 'organizer-other');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Readers',
  });
  for (const person of [participant, other]) {
    const invite = await owner.auth.mutation(
      api.groupInvites.mutations.sendGroupInvite,
      { groupId, inviteePersonId: person.personId }
    );
    await person.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
      inviteId: invite.inviteId,
    });
  }
  const { eventId } = await owner.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'A Group-owned Event' }
  );
  const membershipId = await t.run(async ctx => {
    await ctx.db.patch(eventId, { category: 'GROUP', groupId });
    const currentGroupMembership = await ctx.db
      .query('groupMemberships')
      .withIndex('by_groupId_and_personId', q =>
        q.eq('groupId', groupId).eq('personId', participant.personId)
      )
      .unique();
    return ctx.db.insert('memberships', {
      eventId,
      personId: participant.personId,
      groupMembershipId: currentGroupMembership!._id,
      role: 'ATTENDEE',
      rsvpStatus: 'MAYBE',
    });
  });
  return { t, owner, participant, other, groupId, eventId, membershipId };
}

it('adds a named Organizer only after participant consent and preserves attendance and ownership', async () => {
  const { t, owner, participant, eventId, membershipId } = await fixture();
  await t.run(async ctx => {
    const ownerAttendance = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', owner.personId).eq('eventId', eventId)
      )
      .unique();
    await ctx.db.delete(ownerAttendance!._id);
  });
  const pending = await owner.auth.mutation(offer, {
    eventId,
    recipientId: participant.personId,
  });
  expect(pending.status).toBe('PENDING');
  expect(
    await participant.auth.query(api.groupEvents.organizerQueries.getMyOffer, {
      eventId,
    })
  ).toEqual(pending);
  expect(
    await owner.auth.mutation(offer, {
      eventId,
      recipientId: participant.personId,
    })
  ).toEqual(pending);
  expect(
    await owner.auth.query(api.groupEvents.queries.getEventContext, {
      eventId,
    })
  ).toMatchObject({ membershipId: null, effectiveRole: 'ORGANIZER' });
  const before = await participant.auth.query(
    api.events.queries.getEventHeader,
    { eventId }
  );
  expect(before.userMembership.role).toBe('ATTENDEE');
  expect(
    await participant.auth.mutation(respond, {
      eventId,
      offerId: pending.offerId,
      decision: 'ACCEPTED',
    })
  ).toMatchObject({ status: 'ACCEPTED' });
  const after = await participant.auth.query(
    api.events.queries.getEventHeader,
    { eventId }
  );
  expect(after.userMembership._id).toBe(membershipId);
  expect(after.userMembership.role).toBe('ORGANIZER');
  expect(after.userMembership.rsvpStatus).toBe('MAYBE');
  expect(after.event.creatorId).toBe(owner.personId);
});

it('lets managers revoke and named Organizers resign without removing attendance', async () => {
  const { owner, participant, eventId, membershipId } = await fixture();
  const pending = await owner.auth.mutation(offer, {
    eventId,
    recipientId: participant.personId,
  });
  await participant.auth.mutation(respond, {
    eventId,
    offerId: pending.offerId,
    decision: 'ACCEPTED',
  });
  expect(
    await owner.auth.mutation(revoke, {
      eventId,
      personId: participant.personId,
    })
  ).toEqual({ membershipId, role: 'ATTENDEE' });
  expect(
    await owner.auth.mutation(revoke, {
      eventId,
      personId: participant.personId,
    })
  ).toEqual({ membershipId, role: 'ATTENDEE' });
  const next = await owner.auth.mutation(offer, {
    eventId,
    recipientId: participant.personId,
  });
  await participant.auth.mutation(respond, {
    eventId,
    offerId: next.offerId,
    decision: 'ACCEPTED',
  });
  expect(await participant.auth.mutation(resign, { eventId })).toEqual({
    membershipId,
    role: 'ATTENDEE',
  });
  const after = await participant.auth.query(
    api.events.queries.getEventHeader,
    {
      eventId,
    }
  );
  expect(after.userMembership._id).toBe(membershipId);
  expect(after.userMembership.rsvpStatus).toBe('MAYBE');
  expect(after.userMembership.role).toBe('ATTENDEE');
});

it('lets a named Organizer leave while protecting current Group managers from removal', async () => {
  const { t, owner, participant, eventId } = await fixture();
  const pending = await owner.auth.mutation(offer, {
    eventId,
    recipientId: participant.personId,
  });
  await participant.auth.mutation(respond, {
    eventId,
    offerId: pending.offerId,
    decision: 'ACCEPTED',
  });
  const ownerMembership = await t.run(ctx =>
    ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', owner.personId).eq('eventId', eventId)
      )
      .unique()
  );
  await expect(
    owner.auth.mutation(api.events.mutations.removeMember, {
      membershipId: ownerMembership!._id,
    })
  ).rejects.toThrow();
  await owner.auth.mutation(resign, { eventId });
  await expect(
    participant.auth.mutation(api.events.mutations.leaveEvent, {
      eventId,
    })
  ).resolves.toEqual({ success: true });
});

it('keeps Group association and roles out of the Independent ownership transfer path', async () => {
  const { owner, participant, eventId } = await fixture();
  await expect(
    owner.auth.mutation(api.eventTransfers.mutations.offer, {
      eventId,
      recipientId: participant.personId,
    })
  ).rejects.toThrow();
});

it('keeps offers private and requires the current participant to accept', async () => {
  const { owner, participant, other, eventId } = await fixture();
  const pending = await owner.auth.mutation(offer, {
    eventId,
    recipientId: participant.personId,
  });
  expect(
    await other.auth.query(getOffer, { eventId, offerId: pending.offerId })
  ).toBeNull();
  await expect(
    other.auth.mutation(respond, {
      eventId,
      offerId: pending.offerId,
      decision: 'ACCEPTED',
    })
  ).rejects.toThrow();
  await expect(
    participant.auth.mutation(offer, {
      eventId,
      recipientId: other.personId,
    })
  ).rejects.toThrow();
  expect(
    await participant.auth.mutation(respond, {
      eventId,
      offerId: pending.offerId,
      decision: 'DECLINED',
    })
  ).toMatchObject({ status: 'DECLINED' });
  expect(
    (
      await participant.auth.query(api.events.queries.getEventHeader, {
        eventId,
      })
    ).userMembership.role
  ).toBe('ATTENDEE');
});

it('never accepts an old offer after Group departure and rejoin', async () => {
  const { owner, participant, groupId, eventId } = await fixture();
  const pending = await owner.auth.mutation(offer, {
    eventId,
    recipientId: participant.personId,
  });
  await participant.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId,
  });
  const invite = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    {
      groupId,
      inviteePersonId: participant.personId,
    }
  );
  await participant.auth.mutation(
    api.groupInvites.mutations.acceptGroupInvite,
    {
      inviteId: invite.inviteId,
    }
  );
  await expect(
    participant.auth.mutation(respond, {
      eventId,
      offerId: pending.offerId,
      decision: 'ACCEPTED',
    })
  ).rejects.toThrow();
});
