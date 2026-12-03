import { afterEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

it('keeps the Independent Event post feed roster private to the configured role', async () => {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const organizer = await createAuthAccount(t, 'discussion-private-organizer');
  const moderator = await createAuthAccount(t, 'discussion-private-moderator');
  const { eventId } = await organizer.auth.mutation(
    api.events.mutations.createEvent,
    {
      title: 'Organizer-only attendance',
      permissions: { viewAttendeeList: 'ORGANIZER' },
    }
  );
  await t.run(ctx =>
    ctx.db.insert('memberships', {
      eventId,
      personId: moderator.personId,
      role: 'MODERATOR',
      rsvpStatus: 'YES',
    })
  );

  const feed = await moderator.auth.query(api.posts.queries.getEventPostFeed, {
    eventId,
  });
  expect(feed.event.memberships.map(member => member.personId)).toEqual([
    moderator.personId,
  ]);
});

it('denies stale Group Event participants at every discussion entry point before cleanup', async () => {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'discussion-group-owner');
  const formerMember = await createAuthAccount(t, 'discussion-former-member');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Reading group',
  });
  const { eventId } = await owner.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Group discussion' }
  );
  const { postId } = await owner.auth.mutation(api.posts.mutations.createPost, {
    eventId,
    title: 'Private discussion',
    content: 'Members only',
  });
  await t.run(async ctx => {
    await ctx.db.patch(eventId, { category: 'GROUP', groupId });
    await ctx.db.insert('memberships', {
      eventId,
      personId: formerMember.personId,
      role: 'ATTENDEE',
      rsvpStatus: 'YES',
    });
  });
  const queryCases = [
    () => formerMember.auth.query(api.posts.queries.getPost, { postId }),
    () => formerMember.auth.query(api.posts.queries.getPostDetail, { postId }),
    () =>
      formerMember.auth.query(api.posts.queries.getEventPostFeed, { eventId }),
    () =>
      formerMember.auth.query(api.posts.queries.getEventPostFeedPage, {
        eventId,
        paginationOpts: { cursor: null, numItems: 10 },
      }),
    () => formerMember.auth.query(api.posts.queries.getPostReplies, { postId }),
    () =>
      formerMember.auth.query(api.replies.queries.getRepliesByPost, { postId }),
    () =>
      t.query(internal.discussion.rest.list, {
        kind: 'posts',
        parentId: eventId,
        personId: formerMember.personId,
      }),
    () =>
      formerMember.auth.mutation(api.posts.mutations.createPost, {
        eventId,
        title: 'Stale post',
        content: 'Should be rejected',
      }),
  ];
  for (const query of queryCases) await expect(query()).rejects.toThrow();
});

it('lets a Group manager moderate discussion without joining the Event roster', async () => {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'discussion-nonattending-owner');
  const participant = await createAuthAccount(t, 'discussion-current-member');
  const departed = await createAuthAccount(t, 'discussion-departed-member');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Managed group',
  });
  const { eventId } = await owner.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Group discussion' }
  );
  const { postId } = await owner.auth.mutation(api.posts.mutations.createPost, {
    eventId,
    title: 'Managed discussion',
    content: 'Discuss here',
  });
  await t.run(async ctx => {
    await ctx.db.patch(eventId, { category: 'GROUP', groupId });
    const groupMembershipId = await ctx.db.insert('groupMemberships', {
      groupId,
      personId: participant.personId,
      role: 'MEMBER',
      joinedAt: Date.now(),
    });
    await ctx.db.insert('memberships', {
      eventId,
      personId: participant.personId,
      groupMembershipId,
      role: 'ATTENDEE',
      rsvpStatus: 'PENDING',
    });
    await ctx.db.insert('memberships', {
      eventId,
      personId: departed.personId,
      role: 'ATTENDEE',
      rsvpStatus: 'YES',
    });
    const membership = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', owner.personId).eq('eventId', eventId)
      )
      .unique();
    await ctx.db.delete(membership!._id);
  });
  expect(
    await owner.auth.query(api.posts.queries.getPost, { postId })
  ).toMatchObject({
    canPin: true,
    canSetRepliesDisabled: true,
  });
  await expect(
    owner.auth.mutation(api.posts.mutations.setRepliesDisabled, {
      postId,
      repliesDisabled: true,
      expectedRevision: 0,
    })
  ).resolves.toEqual({ repliesDisabled: true, revision: 1 });
  const created = await owner.auth.mutation(api.posts.mutations.createPost, {
    eventId,
    title: 'Manager update',
    content: 'Management without attendance',
  });
  expect(created.post.membershipId).toBeUndefined();
  expect(
    await participant.auth.query(api.posts.queries.getPost, { postId })
  ).toMatchObject({ canPin: false, canSetRepliesDisabled: false });
  const feed = await owner.auth.query(api.posts.queries.getEventPostFeed, {
    eventId,
  });
  expect(feed.event.memberships.map(member => member.personId)).toEqual([
    participant.personId,
  ]);
  expect(feed.event.memberships[0].rsvpStatus).toBe('PENDING');
});
