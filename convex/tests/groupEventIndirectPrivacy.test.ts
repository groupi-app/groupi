import { afterEach, expect, test, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import {
  checkCanSendEventInvite,
  checkCanSendFriendRequest,
} from '../lib/privacy';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.unstubAllEnvs());

test('mutual reads and consent only use current Group Event participation', async () => {
  const issuer = 'https://consent.example/oauth';
  vi.stubEnv('DELEGATED_ISSUER', issuer);
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'mutual-events-owner');
  const attendee = await createAuthAccount(t, 'mutual-events-attendee');
  const appId = await attendee.auth.mutation(
    api.delegatedApps.mutations.registerApp,
    {
      name: 'Calendar',
      purpose: 'Display chosen events',
      clientType: 'native',
      redirectUris: ['https://calendar.example/callback'],
    }
  );
  await t.mutation(internal.delegatedApps.storage.prepareConsent, {
    interactionId: 'event-consent',
    appId,
    instanceId: issuer,
    requestedScopes: ['openid', 'events.read'],
    expiresAt: Date.now() + 60_000,
  });

  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Private group',
  });
  const { groupEventId, independentEventId, attendeeGroupMembershipId } =
    await t.run(async ctx => {
      const now = Date.now();
      const ownerGroupMembership = await ctx.db
        .query('groupMemberships')
        .withIndex('by_groupId_and_personId', q =>
          q.eq('groupId', groupId).eq('personId', owner.personId)
        )
        .unique();
      const attendeeGroupMembershipId = await ctx.db.insert(
        'groupMemberships',
        {
          groupId,
          personId: attendee.personId,
          role: 'MEMBER',
          joinedAt: now,
        }
      );
      const defaults = {
        creatorId: owner.personId,
        timezone: 'UTC',
        potentialDateTimes: [],
        createdAt: now,
        updatedAt: now,
      };
      const groupEventId = await ctx.db.insert('events', {
        ...defaults,
        category: 'GROUP',
        groupId,
        title: 'Private event',
        completedAt: now,
      });
      const independentEventId = await ctx.db.insert('events', {
        ...defaults,
        title: 'Independent event',
      });
      for (const [personId, groupMembershipId] of [
        [owner.personId, ownerGroupMembership!._id],
        [attendee.personId, attendeeGroupMembershipId],
      ] as const) {
        await ctx.db.insert('memberships', {
          personId,
          groupMembershipId,
          eventId: groupEventId,
          role: 'ATTENDEE',
          rsvpStatus: 'YES',
        });
      }
      await ctx.db.insert('memberships', {
        personId: attendee.personId,
        eventId: independentEventId,
        role: 'ATTENDEE',
        rsvpStatus: 'PENDING',
      });
      await ctx.db.insert('friendships', {
        requesterId: attendee.personId,
        addresseeId: owner.personId,
        status: 'PENDING',
        createdAt: now,
      });
      await ctx.db.insert('personSettings', {
        personId: owner.personId,
        allowEventInvitesFrom: 'EVENT_MEMBERS',
        allowFriendRequestsFrom: 'EVENT_MEMBERS',
      });
      return { groupEventId, independentEventId, attendeeGroupMembershipId };
    });

  const sharedByPerson = () =>
    owner.auth.query(api.users.queries.fetchMutualEvents, {
      otherPersonId: attendee.personId,
    });
  const sharedByUser = () =>
    attendee.auth.query(api.users.queries.fetchMutualEventsByUserId, {
      otherUserId: owner.user._id,
    });
  const suggestions = () =>
    owner.auth.query(api.friends.queries.getUsersWithMutualEvents, {});
  const pending = () =>
    owner.auth.query(api.friends.queries.getPendingRequests, {});
  const consent = () =>
    attendee.auth.query(api.delegatedApps.queries.getConsentRequest, {
      interactionId: 'event-consent',
    });
  const invitationPolicies = () =>
    t.run(async ctx =>
      Promise.all([
        checkCanSendEventInvite(ctx, attendee.personId, owner.personId),
        checkCanSendFriendRequest(ctx, attendee.personId, owner.personId),
      ])
    );

  expect(await sharedByPerson()).toMatchObject([{ id: groupEventId }]);
  expect(await sharedByUser()).toMatchObject([{ id: groupEventId }]);
  expect(await suggestions()).toMatchObject([
    { personId: attendee.personId, mutualEventCount: 1 },
  ]);
  expect(await pending()).toMatchObject([{ mutualEventCount: 1 }]);
  expect(await invitationPolicies()).toMatchObject([
    { allowed: true },
    { allowed: true },
  ]);
  expect((await consent())?.events).toEqual([
    { _id: groupEventId, title: 'Private event' },
    { _id: independentEventId, title: 'Independent event' },
  ]);

  await t.run(async ctx => {
    await ctx.db.delete(attendeeGroupMembershipId);
    await ctx.db.insert('groupMemberships', {
      groupId,
      personId: attendee.personId,
      role: 'MEMBER',
      joinedAt: Date.now(),
    });
  });

  expect(await sharedByPerson()).toEqual([]);
  expect(await sharedByUser()).toEqual([]);
  expect(await suggestions()).toEqual([]);
  expect(await pending()).toMatchObject([{ mutualEventCount: 0 }]);
  expect(await invitationPolicies()).toMatchObject([
    { allowed: false },
    { allowed: false },
  ]);
  expect((await consent())?.events).toEqual([
    { _id: independentEventId, title: 'Independent event' },
  ]);
});
