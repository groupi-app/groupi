import { afterEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'notify-group-owner');
  const member = await createAuthAccount(t, 'notify-group-member');
  const departed = await createAuthAccount(t, 'notify-group-departed');
  const manager = await createAuthAccount(t, 'notify-group-manager');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Notification group',
  });
  for (const person of [member, departed]) {
    const invite = await owner.auth.mutation(
      api.groupInvites.mutations.sendGroupInvite,
      {
        groupId,
        inviteePersonId: person.personId,
      }
    );
    await person.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
      inviteId: invite.inviteId,
    });
  }
  await t.run(ctx =>
    ctx.db.insert('groupMemberships', {
      groupId,
      personId: manager.personId,
      role: 'MODERATOR',
      joinedAt: Date.now(),
    })
  );
  const { eventId } = await t.mutation(internal.groupEvents.creation.create, {
    groupId,
    personId: owner.personId,
    userId: owner.user._id,
    event: { title: 'Group gathering' },
  });
  for (const person of [member, departed]) {
    await person.auth.mutation(api.events.mutations.joinDiscoverableEvent, {
      eventId,
    });
    await person.auth.mutation(api.events.mutations.updateRSVP, {
      eventId,
      rsvpStatus: 'YES',
    });
  }
  await t.run(ctx =>
    ctx.db.patch(eventId, { chosenDateTime: Date.now() + 86400000 })
  );
  const leaveAndRejoin = async () => {
    await departed.auth.mutation(api.groupModeration.mutations.leaveGroup, {
      groupId,
    });
    const invite = await owner.auth.mutation(
      api.groupInvites.mutations.sendGroupInvite,
      {
        groupId,
        inviteePersonId: departed.personId,
      }
    );
    await departed.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
      inviteId: invite.inviteId,
    });
  };
  const inbox = async (person: typeof owner) =>
    (
      await person.auth.query(
        api.notifications.queries.fetchNotificationsForPerson,
        { limit: 100 }
      )
    ).notifications.filter(notification => notification.eventId === eventId);
  return {
    t,
    owner,
    member,
    departed,
    manager,
    eventId,
    leaveAndRejoin,
    inbox,
  };
}

it('sends scheduled reminders only to current actual Group Event participants before cleanup', async () => {
  const f = await fixture();
  await f.leaveAndRejoin();
  const result = await f.t.mutation(internal.reminders.mutations.sendReminder, {
    eventId: f.eventId,
    reminderOffset: '1_HOUR',
  });
  expect(result).toMatchObject({
    sent: 2,
    sentToAttending: 1,
    sentToNonRsvp: 1,
  });
  expect(
    (await f.inbox(f.member)).filter(n => n.type === 'EVENT_REMINDER')
  ).toHaveLength(1);
  expect(
    (await f.inbox(f.departed)).filter(n => n.type === 'EVENT_REMINDER')
  ).toHaveLength(0);
  expect(
    (await f.inbox(f.manager)).filter(n => n.type === 'EVENT_REMINDER')
  ).toHaveLength(0);
});

it('excludes stale participants and unjoined managers from new post broadcasts', async () => {
  const f = await fixture();
  await f.leaveAndRejoin();
  const { postId } = await f.owner.auth.mutation(
    api.posts.mutations.createPost,
    {
      eventId: f.eventId,
      title: 'Current members',
      content: 'Private Event update',
    }
  );
  expect(
    (await f.inbox(f.member)).filter(
      n => n.type === 'NEW_POST' && n.postId === postId
    )
  ).toHaveLength(1);
  expect(
    (await f.inbox(f.departed)).filter(
      n => n.type === 'NEW_POST' && n.postId === postId
    )
  ).toHaveLength(0);
  expect(
    (await f.inbox(f.manager)).filter(
      n => n.type === 'NEW_POST' && n.postId === postId
    )
  ).toHaveLength(0);
});

it('does not notify a departed thread author about new private replies after rejoining the Group', async () => {
  const f = await fixture();
  const { postId } = await f.departed.auth.mutation(
    api.posts.mutations.createPost,
    {
      eventId: f.eventId,
      title: 'Earlier discussion',
      content: 'Started before leaving',
    }
  );
  await f.leaveAndRejoin();
  await f.member.auth.mutation(api.replies.mutations.createReply, {
    postId,
    text: 'Current participant response',
  });
  expect(
    (await f.inbox(f.departed)).filter(
      n => n.type === 'NEW_REPLY' && n.postId === postId
    )
  ).toHaveLength(0);
});

it('limits mention notifications to currently registered Group Event participants', async () => {
  const f = await fixture();
  await f.leaveAndRejoin();
  const { postId } = await f.owner.auth.mutation(
    api.posts.mutations.createPost,
    {
      eventId: f.eventId,
      title: 'Mentioned participants',
      content: `<p><span class="mention" data-id="${f.member.personId}">Member</span> <span class="mention" data-id="${f.departed.personId}">Former participant</span></p>`,
    }
  );
  expect(
    (await f.inbox(f.member)).filter(
      n => n.type === 'USER_MENTIONED' && n.postId === postId
    )
  ).toHaveLength(1);
  expect(
    (await f.inbox(f.departed)).filter(
      n => n.type === 'USER_MENTIONED' && n.postId === postId
    )
  ).toHaveLength(0);
});

it('retires former Event moderator notification eligibility without enrolling Group managers', async () => {
  const f = await fixture();
  await f.t.run(async ctx => {
    const membership = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', f.departed.personId).eq('eventId', f.eventId)
      )
      .unique();
    await ctx.db.patch(membership!._id, { role: 'MODERATOR' });
  });
  await f.leaveAndRejoin();
  const ownerBefore = (await f.inbox(f.owner)).filter(
    n => n.type === 'USER_RSVP'
  ).length;
  await f.member.auth.mutation(api.events.mutations.updateRSVP, {
    eventId: f.eventId,
    rsvpStatus: 'MAYBE',
  });
  expect(
    (await f.inbox(f.owner)).filter(n => n.type === 'USER_RSVP')
  ).toHaveLength(ownerBefore + 1);
  expect(
    (await f.inbox(f.departed)).filter(n => n.type === 'USER_RSVP')
  ).toHaveLength(0);
  expect(
    (await f.inbox(f.manager)).filter(n => n.type === 'USER_RSVP')
  ).toHaveLength(0);
});
