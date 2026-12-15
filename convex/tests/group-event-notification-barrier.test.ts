import { afterEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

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

it('redacts old Group Event inbox context and cancels queued delivery after a member leaves and rejoins', async () => {
  const f = await fixture();
  await f.departed.auth.mutation(
    api.pushNotifications.mutations.registerDevice,
    {
      token: 'ExpoPushToken[group-event-fixture]',
      deviceId: 'group-event-fixture',
      platform: 'ios',
      projectId: 'project-a',
      appId: 'gg.groupi.mobile',
    }
  );
  const { postId } = await f.owner.auth.mutation(
    api.posts.mutations.createPost,
    {
      eventId: f.eventId,
      title: 'Original title',
      content: 'Participant discussion',
    }
  );
  const notification = (await f.inbox(f.departed)).find(
    n => n.type === 'NEW_POST' && n.postId === postId
  )!;
  expect(notification).toMatchObject({
    event: { title: 'Group gathering' },
    post: { title: 'Original title' },
    author: { id: f.owner.personId },
  });
  const deliveryId = await f.t.run(async ctx => {
    const delivery = await ctx.db
      .query('pushDeliveries')
      .withIndex('by_notification', q =>
        q.eq('notificationId', notification.id)
      )
      .unique();
    await ctx.db.patch(delivery!._id, { status: 'SENDING', attempts: 2 });
    return delivery!._id;
  });
  const push = () =>
    f.t.query(internal.pushNotifications.queries.resolveDeliveryJobs, {
      deliveryIds: [deliveryId],
      purpose: 'send',
    });
  expect((await push()).ready).toHaveLength(1);

  const fetchWebhook = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetchWebhook);
  const sendWebhook = () =>
    f.t.action(internal.notifications.actions.sendExternalNotifications, {
      notificationId: notification.id,
      emails: [],
      webhooks: [
        {
          url: 'https://example.test/webhook',
          payload: '{"title":"Original title"}',
        },
      ],
    });
  expect((await sendWebhook()).webhooksSent).toBe(1);

  await f.leaveAndRejoin();
  await f.t.run(async ctx => {
    await ctx.db.patch(f.eventId, { title: 'Updated private Event' });
    await ctx.db.patch(postId, { title: 'Updated private post' });
  });

  const readNative = await f.departed.auth.query(
    api.notifications.queries.fetchNotificationsForPerson,
    { limit: 100 }
  );
  const readRest = await f.t.query(
    internal.notifications.rest.listNotificationsPage,
    {
      personId: f.departed.personId,
      unreadOnly: false,
      limit: 100,
      cursor: null,
    }
  );
  expect(readRest).toHaveProperty('items');
  if (!('items' in readRest)) throw new Error('Expected REST inbox');
  for (const inbox of [readNative.notifications, readRest.items]) {
    const row = inbox.find(n => n.id === notification.id);
    expect(row).toMatchObject({ event: null, post: null, author: null });
    expect(row).not.toHaveProperty('eventId');
    expect(row).not.toHaveProperty('postId');
    expect(row).not.toHaveProperty('authorId');
  }

  expect(await push()).toEqual({
    ready: [],
    cancelled: [{ deliveryId, attempts: 2 }],
  });
  expect((await sendWebhook()).webhooksSent).toBe(0);
  expect(fetchWebhook).toHaveBeenCalledTimes(1);
});

it('keeps a direct removal notice deliverable after the Event registration ends', async () => {
  const f = await fixture();
  await f.member.auth.mutation(api.pushNotifications.mutations.registerDevice, {
    token: 'ExpoPushToken[group-event-removal]',
    deviceId: 'group-event-removal',
    platform: 'ios',
    projectId: 'project-a',
    appId: 'gg.groupi.mobile',
  });
  await f.t.run(async ctx => {
    const settings = await ctx.db
      .query('personSettings')
      .withIndex('by_person', q => q.eq('personId', f.member.personId))
      .unique();
    await ctx.db.insert('notificationMethods', {
      settingsId: settings!._id,
      type: 'EMAIL',
      enabled: true,
      value: f.member.user.email,
    });
    await ctx.db.insert('notificationMethods', {
      settingsId: settings!._id,
      type: 'WEBHOOK',
      enabled: true,
      value: 'https://example.test/webhook',
      webhookFormat: 'DISCORD',
    });
  });
  const membership = await f.t.run(ctx =>
    ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', f.member.personId).eq('eventId', f.eventId)
      )
      .unique()
  );
  await f.owner.auth.mutation(api.events.mutations.removeMember, {
    membershipId: membership!._id,
  });
  const rows = await f.member.auth.query(
    api.notifications.queries.fetchNotificationsForPerson,
    { limit: 100 }
  );
  const removal = rows.notifications.find(n => n.type === 'USER_LEFT');
  expect(removal).toMatchObject({
    groupEventRemovalNotice: true,
    event: null,
    author: null,
  });
  const delivery = await f.t.run(ctx =>
    ctx.db
      .query('pushDeliveries')
      .withIndex('by_notification', q => q.eq('notificationId', removal!.id))
      .unique()
  );
  expect(delivery).toMatchObject({
    destination: 'notifications',
    title: 'You were removed from a Group Event',
    body: 'You were removed from a Group Event',
  });
  expect(delivery).not.toHaveProperty('eventId');
  expect(delivery).not.toHaveProperty('groupId');
  const jobs = await f.t.run(ctx =>
    ctx.db.system.query('_scheduled_functions').collect()
  );
  const job = jobs
    .filter(
      job => job.name === 'notifications/actions:sendExternalNotifications'
    )
    .flatMap(job => job.args)
    .find(args => args.notificationId === removal!.id);
  expect(job).toMatchObject({
    contextFreeRemovalNotice: true,
    emails: [
      {
        to: f.member.user.email,
        subject: 'You were removed from a Group Event',
        html: expect.stringContaining('/notifications"'),
      },
    ],
    webhooks: [
      {
        url: 'https://example.test/webhook',
        payload: expect.stringContaining('You were removed from a Group Event'),
      },
    ],
  });
  expect(job.emails[0].html).toContain('You were removed from a Group Event');
  expect(JSON.parse(job.webhooks[0].payload).embeds[0].url).toMatch(
    /\/notifications$/
  );
  const content = JSON.stringify({
    emails: job.emails,
    webhooks: job.webhooks,
  });
  for (const secret of [
    'Group gathering',
    f.eventId,
    f.owner.user.email,
    f.owner.user.name,
  ]) {
    expect(content).not.toContain(secret);
  }
  expect(
    await f.t.query(
      internal.notifications.queries.canDeliverEventNotification,
      {
        notificationId: removal!.id,
      }
    )
  ).toBe(false);

  expect(
    await f.t.query(
      internal.notifications.queries.canDeliverEventNotification,
      {
        notificationId: removal!.id,
        contextFreeRemovalNotice: true,
      }
    )
  ).toBe(true);
});

it('preserves notifications for an accepted guest until guest access is disabled', async () => {
  const f = await fixture();
  const guest = await createAuthAccount(f.t, 'notify-group-guest');
  await f.t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
    eventId: f.eventId,
    personId: f.owner.personId,
    enabled: true,
  });
  const invite = await f.t.mutation(
    internal.invites.groupGuestInvitations.issue,
    {
      eventId: f.eventId,
      personId: f.owner.personId,
      email: guest.user.email,
      operationId: 'guest-notifications',
    }
  );
  await f.t.mutation(internal.invites.groupGuestInvitations.accept, {
    personId: guest.personId,
    token: invite.token,
  });
  await f.owner.auth.mutation(api.posts.mutations.createPost, {
    eventId: f.eventId,
    title: 'Guest discussion',
    content: 'Available to accepted guests',
  });

  const readInbox = async () =>
    (
      await guest.auth.query(
        api.notifications.queries.fetchNotificationsForPerson,
        { limit: 100 }
      )
    ).notifications.find(n => n.type === 'NEW_POST');
  const notification = await readInbox();
  expect(notification).toMatchObject({
    post: { title: 'Guest discussion' },
    event: { id: f.eventId },
  });

  const canDeliver = () =>
    f.t.query(internal.notifications.queries.canDeliverEventNotification, {
      notificationId: notification!.id,
    });
  expect(await canDeliver()).toBe(true);

  await f.t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
    eventId: f.eventId,
    personId: f.owner.personId,
    enabled: false,
    confirmGuestRemoval: true,
  });
  expect(await readInbox()).toMatchObject({
    event: null,
    post: null,
    author: null,
  });
  expect(await canDeliver()).toBe(false);
});
