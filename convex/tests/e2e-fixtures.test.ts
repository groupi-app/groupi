import { createAuthAccount } from './auth.helpers';
import presenceTest from '@convex-dev/presence/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import betterAuthSchema from '../betterAuth/schema';
import { createTestInstance } from './test_helpers';

// Avoid deep generated API instantiation in Convex test files.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-explicit-any
const { api, components, internal }: any = require('../_generated/api');

const FIXTURE_KEY = 'mobile-e2e-fixture-key-with-32-characters';
const betterAuthModules = import.meta.glob('../betterAuth/**/*.ts');

function createE2ETestInstance() {
  const t = createTestInstance();
  t.registerComponent('betterAuth', betterAuthSchema, betterAuthModules);
  presenceTest.register(t);
  return t;
}

const originalEnvironment = {
  E2E_TESTING: process.env.E2E_TESTING,
  E2E_FIXTURE_KEY: process.env.E2E_FIXTURE_KEY,
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
  SITE_URL: process.env.SITE_URL,
};

function restoreEnvironment(
  name: keyof typeof originalEnvironment,
  value: string | undefined
) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

describe('native E2E fixtures', () => {
  beforeEach(() => {
    process.env.E2E_TESTING = 'true';
    process.env.E2E_FIXTURE_KEY = FIXTURE_KEY;
    process.env.BETTER_AUTH_SECRET =
      'test-only-better-auth-secret-with-sufficient-length';
    process.env.SITE_URL = 'https://preview.groupi.example';
  });

  afterEach(() => {
    for (const [name, value] of Object.entries(originalEnvironment)) {
      restoreEnvironment(
        name as keyof typeof originalEnvironment,
        value as string | undefined
      );
    }
  });

  it('cleans only the selected fixture Event audience grants while preserving the Group and other independent Events', async () => {
    const t = createE2ETestInstance();
    const owner = await createAuthAccount(t, 'audience-e2e-cleanup');
    const groupId = await owner.auth.mutation(
      api.groups.mutations.createGroup,
      { name: 'Fixture audience' }
    );
    const selected = await t.mutation(api.e2e.mutations.createMobileFixture, {
      fixtureKey: FIXTURE_KEY,
    });
    const retained = await owner.auth.mutation(
      api.events.mutations.createEvent,
      { title: 'Retained Event' }
    );
    await owner.auth.mutation(
      api.groupEventAudiences.mutations.shareEventWithGroup,
      { groupId, eventId: retained.eventId }
    );
    // Simulate an existing grant on the fixture-owned Event.
    await t.run(async ctx => {
      const grant = await ctx.db
        .query('groupEventAudiences')
        .withIndex('by_eventId', q => q.eq('eventId', retained.eventId))
        .first();
      if (!grant) throw new Error('Expected a control grant');
      const { _id, _creationTime, ...data } = grant;
      await ctx.db.insert('groupEventAudiences', {
        ...data,
        eventId: selected.eventId,
      });
    });
    expect(
      await t.mutation(api.e2e.mutations.cleanupFixtureAttempt, {
        fixtureKey: FIXTURE_KEY,
        fixtureId: selected.fixtureId,
      })
    ).toMatchObject({ success: true });
    expect(
      await t.run(ctx =>
        ctx.db
          .query('groupEventAudiences')
          .withIndex('by_eventId', q => q.eq('eventId', selected.eventId))
          .collect()
      )
    ).toEqual([]);
    expect(
      (
        await owner.auth.query(
          api.groupEventAudiences.queries.listGroupSharedEvents,
          { groupId, paginationOpts: { numItems: 20, cursor: null } }
        )
      ).page
    ).toMatchObject([{ event: { _id: retained.eventId } }]);
    expect(
      await owner.auth.query(api.groups.queries.getGroup, { groupId })
    ).not.toBeNull();
  });

  it('removes an owned Group with active exclusions and leaves a shared Group consistently', async () => {
    const t = createE2ETestInstance();
    const owner = await createAuthAccount(t, 'retained-group-owner');
    const sharedGroup = await owner.auth.mutation(
      api.groups.mutations.createGroup,
      {
        name: 'Retained Group',
      }
    );
    const fixture = await t.mutation(api.e2e.mutations.createMobileFixture, {
      fixtureKey: FIXTURE_KEY,
    });
    await t.mutation(api.e2e.mutations.redeemMobileFixture, {
      loginCode: fixture.loginCode,
    });
    const session = await t.query(components.betterAuth.adapter.findOne, {
      model: 'session',
      where: [{ field: 'userId', operator: 'eq', value: fixture.userId }],
    });
    const fixtureAuth = t.withIdentity({
      subject: fixture.userId,
      sessionId: session._id,
    });
    const ownedGroup = await fixtureAuth.mutation(
      api.groups.mutations.createGroup,
      {
        name: 'Disposable Group',
      }
    );
    const { fixtureMembership, departures } = await t.run(async ctx => {
      await ctx.db.patch(sharedGroup, { memberCount: 2 });
      const now = Date.now();
      await ctx.db.insert('communityExclusions', {
        groupId: ownedGroup,
        personId: owner.personId,
        active: true,
        generation: 1,
        operationId: 'e2e-fixture-exclusion',
        eventIds: [],
        cleanup: 'complete',
        conflicts: [],
        createdAt: now,
        updatedAt: now,
      });
      const fixtureMembership = await ctx.db.insert('groupMemberships', {
        groupId: sharedGroup,
        personId: fixture.personId,
        role: 'MEMBER',
        joinedAt: now,
      });
      const departures = await Promise.all(
        [ownedGroup, sharedGroup].map(async groupId => {
          const groupMembershipId = await ctx.db.insert('groupMemberships', {
            groupId,
            personId: owner.personId,
            role: 'MEMBER',
            joinedAt: now,
          });
          await ctx.db.delete(groupMembershipId);
          return ctx.db.insert('groupMembershipDepartures', {
            groupId,
            personId: owner.personId,
            groupMembershipId,
            endedAt: now,
            cleanup: 'COMPLETE',
          });
        })
      );
      return { fixtureMembership, departures };
    });

    expect(
      await t.mutation(api.e2e.mutations.cleanupFixtureAttempt, {
        fixtureKey: FIXTURE_KEY,
        fixtureId: fixture.fixtureId,
      })
    ).toMatchObject({ success: true });
    expect(await t.run(ctx => ctx.db.get(ownedGroup))).toBeNull();
    expect(await t.run(ctx => ctx.db.get(departures[0]))).toBeNull();
    expect(await t.run(ctx => ctx.db.get(departures[1]))).not.toBeNull();
    expect(await t.run(ctx => ctx.db.get(fixtureMembership))).toBeNull();
    expect(await t.run(ctx => ctx.db.get(sharedGroup))).toMatchObject({
      memberCount: 1,
    });
  });

  it('redeems a web fixture login and cleans up an unused web link', async () => {
    const t = createE2ETestInstance();
    const fixtureId = await t.mutation(api.e2e.mutations.beginFixtureAttempt, {
      fixtureKey: FIXTURE_KEY,
      runId: 'web',
      attemptId: 'email',
    });
    const args = {
      fixtureKey: FIXTURE_KEY,
      fixtureId,
      email: 'fixture-sign-in@example.invalid',
    };
    await t.mutation(api.e2e.mutations.createTestSession, {
      ...args,
      name: 'Fixture',
      username: 'fixture-sign-in',
    });
    const redeemable = await t.mutation(
      api.e2e.mutations.createMagicLinkToken,
      args
    );
    const link = new URL(redeemable.url);
    link.searchParams.set('callbackURL', '/events');
    const response = await t.fetch(link.pathname + link.search);
    expect(response.status).toBe(302);
    expect(response.headers.get('set-cookie')).toContain('session_token');

    const unused = await t.mutation(
      api.e2e.mutations.createMagicLinkToken,
      args
    );
    await t.mutation(api.e2e.mutations.cleanupFixtureAttempt, {
      fixtureKey: FIXTURE_KEY,
      fixtureId,
    });
    const retiredLink = new URL(unused.url);
    retiredLink.searchParams.set('callbackURL', '/events');
    const retired = await t.fetch(retiredLink.pathname + retiredLink.search);
    expect(retired.headers.get('location')).toContain('error=INVALID_TOKEN');
    expect(retired.headers.get('set-cookie')).toBeNull();
  });

  it('tracks Better Auth magic links for fixture users and preserves an unrelated live link', async () => {
    const t = createE2ETestInstance();
    const runId = 'auth-verifications';
    vi.stubEnv('GROUPI_TEST_RUN_ID', runId);
    vi.stubEnv('GROUPI_TEST_RUN_EXPIRES_AT', String(Date.now() + 60_000));
    vi.stubEnv('GROUPI_TEST_DELIVERY_MODE', 'capture');
    try {
      const fixtureId = await t.mutation(
        api.e2e.mutations.beginFixtureAttempt,
        {
          fixtureKey: FIXTURE_KEY,
          runId,
          attemptId: 'normal-magic-link',
        }
      );
      const email = 'fixture-auth-link@example.invalid';
      await t.mutation(api.e2e.mutations.createTestSession, {
        fixtureId,
        fixtureKey: FIXTURE_KEY,
        email,
        name: 'Fixture',
        username: 'fixture-auth-link',
      });
      const other = await createAuthAccount(t, 'unrelated-magic-link');
      for (const recipient of [email, other.user.email]) {
        const response = await t.fetch('/api/auth/sign-in/magic-link', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: process.env.SITE_URL!,
          },
          body: JSON.stringify({ email: recipient }),
        });
        expect(response.status).toBe(200);
      }
      const verifications = await t.query(
        components.betterAuth.adapter.findMany,
        {
          model: 'verification',
          paginationOpts: { cursor: null, numItems: 10 },
        }
      );
      const owned = verifications.page.find(
        (row: { value: string }) => JSON.parse(row.value).email === email
      );
      const control = verifications.page.find(
        (row: { value: string }) =>
          JSON.parse(row.value).email === other.user.email
      );
      expect(owned).toBeDefined();
      expect(control).toBeDefined();

      await t.mutation(api.e2e.mutations.cleanupFixtureAttempt, {
        fixtureKey: FIXTURE_KEY,
        fixtureId,
      });
      const remaining = await t.query(components.betterAuth.adapter.findMany, {
        model: 'verification',
        paginationOpts: { cursor: null, numItems: 10 },
      });
      expect(remaining.page).toMatchObject([{ _id: control._id }]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('requires the preview-only fixture key before creating data', async () => {
    const t = createE2ETestInstance();

    await expect(
      t.mutation(api.e2e.mutations.createMobileFixture, {
        fixtureKey: 'incorrect-fixture-key-with-32-characters',
      })
    ).rejects.toThrow('E2E fixtures are unavailable');
  });

  it('stays disabled when a deployment has not explicitly enabled E2E', async () => {
    process.env.E2E_TESTING = 'false';
    const t = createE2ETestInstance();

    await expect(
      t.mutation(api.e2e.mutations.createMobileFixture, {
        fixtureKey: FIXTURE_KEY,
      })
    ).rejects.toThrow('E2E fixtures are unavailable');
    await expect(
      t.mutation(api.e2e.mutations.redeemMobileFixture, {
        loginCode: 'mobile_e2e_unavailable',
      })
    ).rejects.toThrow('E2E fixtures are unavailable');
  });

  it('creates, redeems once, and completely cleans an authenticated fixture', async () => {
    const t = createE2ETestInstance();
    const fixture = await t.mutation(api.e2e.mutations.createMobileFixture, {
      fixtureKey: FIXTURE_KEY,
    });

    const records = await t.run(async ctx => ({
      person: await ctx.db.get(fixture.personId),
      event: await ctx.db.get(fixture.eventId),
      membership: await ctx.db.get(fixture.membershipId),
      post: await ctx.db.get(fixture.postId),
    }));
    expect(records.person?.userId).toBe(fixture.userId);
    expect(records.event?.title).toBe(fixture.eventTitle);
    expect(records.membership?.role).toBe('ORGANIZER');
    expect(records.post?.title).toBe(fixture.postTitle);

    const redeemed = await t.mutation(api.e2e.mutations.redeemMobileFixture, {
      loginCode: fixture.loginCode,
    });
    expect(redeemed.eventId).toBe(fixture.eventId);
    expect(redeemed.cookieHeader).toMatch(
      /^__Secure-better-auth\.session_token=/
    );
    await expect(
      t.mutation(api.e2e.mutations.redeemMobileFixture, {
        loginCode: fixture.loginCode,
      })
    ).rejects.toThrow('Invalid or expired E2E login code');

    await t.mutation(api.e2e.mutations.cleanupFixtureAttempt, {
      fixtureKey: FIXTURE_KEY,
      fixtureId: fixture.fixtureId,
    });

    const deleted = await t.run(async ctx => ({
      person: await ctx.db.get(fixture.personId),
      event: await ctx.db.get(fixture.eventId),
      membership: await ctx.db.get(fixture.membershipId),
      post: await ctx.db.get(fixture.postId),
    }));
    expect(deleted).toEqual({
      person: null,
      event: null,
      membership: null,
      post: null,
    });

    const session = await t.query(components.betterAuth.adapter.findOne, {
      model: 'session',
      where: [{ field: 'userId', operator: 'eq', value: fixture.userId }],
    });
    const user = await t.query(components.betterAuth.adapter.findOne, {
      model: 'user',
      where: [{ field: '_id', operator: 'eq', value: fixture.userId }],
    });
    expect(session).toBeNull();
    expect(user).toBeNull();
  });
  it('cleans only listed deleted-parent rooms and listed app users, preserving other rooms and shared tokens', async () => {
    vi.useFakeTimers();
    const t = createE2ETestInstance();
    const roomsToClean = new Set<string>();
    try {
      const own = await t.mutation(api.e2e.mutations.createMobileFixture, {
        fixtureKey: FIXTURE_KEY,
      });
      const other = await t.mutation(api.e2e.mutations.createMobileFixture, {
        fixtureKey: FIXTURE_KEY,
      });
      const ids = {
        own: own.personId,
        other: other.personId,
        eventId: own.eventId,
        postId: own.postId,
        unlistedPostId: other.postId,
      };
      const heartbeat = (roomId: string, userId: string, sessionId: string) => {
        roomsToClean.add(roomId);
        return t.mutation(components.presence.public.heartbeat, {
          roomId,
          userId,
          sessionId,
          interval: 10000,
        });
      };
      const postRoom = `post:${ids.postId}`,
        eventRoom = `event:${ids.eventId}`,
        unlistedRoom = `post:${ids.unlistedPostId}`;
      const selectedPostToken = await heartbeat(
        postRoom,
        ids.own,
        'selected-post'
      );
      await heartbeat(postRoom, ids.other, 'other-in-selected-post');
      const selectedEventToken = await heartbeat(
        eventRoom,
        ids.own,
        'selected-event'
      );
      const retainedToken = await heartbeat(
        unlistedRoom,
        ids.own,
        'owned-user-unlisted-room'
      );
      const appToken = await heartbeat('app', ids.own, 'own-app-session');
      const otherAppToken = await heartbeat(
        'app',
        ids.other,
        'other-app-session'
      );
      const invalidPost = await heartbeat(
        'post:new',
        ids.other,
        'invalid-post-placeholder'
      );
      const invalidEvent = await heartbeat(
        'event:new',
        ids.other,
        'invalid-event-placeholder'
      );
      expect(otherAppToken.roomToken).toBe(appToken.roomToken);
      await t.run(async ctx => {
        for (const [roomId, roomToken] of [
          [postRoom, selectedPostToken.roomToken],
          [eventRoom, selectedEventToken.roomToken],
          [unlistedRoom, retainedToken.roomToken],
          ['app', appToken.roomToken],
          ['post:new', invalidPost.roomToken],
          ['event:new', invalidEvent.roomToken],
        ])
          await ctx.db.insert('presenceRoomAccess', { roomId, roomToken });
        // The cleanup must also recover leaked presence after prior canonical deletion.
        await ctx.db.delete(ids.postId);
        await ctx.db.delete(ids.eventId);
        await ctx.db.delete(ids.own);
        await ctx.db.insert('personPresence', {
          personId: ids.own,
          lastSeen: Date.now(),
        });
        await ctx.db.insert('personPresence', {
          personId: ids.other,
          lastSeen: Date.now(),
        });
      });
      const list = (roomId: string) =>
        t.query(components.presence.public.listRoom, { roomId });
      const registry = () =>
        t.run(ctx => ctx.db.query('presenceRoomAccess').collect());
      const retainedBefore = await list(unlistedRoom),
        appBefore = await list('app'),
        registryBefore = await registry();
      const args = { fixtureKey: FIXTURE_KEY, fixtureId: own.fixtureId };
      await expect(
        t.mutation(api.e2e.mutations.cleanupFixtureAttempt, {
          ...args,
          fixtureKey: 'wrong-fixture-key',
        })
      ).rejects.toThrow('unavailable');
      expect(await list(postRoom)).toHaveLength(2);
      expect(await list('app')).toEqual(appBefore);
      expect(await registry()).toEqual(registryBefore);
      expect(await list('post:new')).toHaveLength(1);
      expect(await list('event:new')).toHaveLength(1);
      await expect(
        t.mutation(api.e2e.mutations.seedPost, {
          ...args,
          eventId: other.eventId,
          authorPersonId: ids.own,
          title: 'Wrong run',
          content: 'Wrong run',
        })
      ).rejects.toThrow('outside this fixture attempt');
      const receipt = await t.mutation(
        api.e2e.mutations.cleanupFixtureAttempt,
        args
      );
      expect(
        await t.run(ctx => ctx.db.query('personPresence').collect())
      ).toMatchObject([{ personId: ids.other }]);
      expect(await list(postRoom)).toEqual([]);
      expect(await list(eventRoom)).toEqual([]);
      expect(await list(unlistedRoom)).toEqual(
        retainedBefore.filter(row => row.userId !== ids.own)
      );
      expect(await list('app')).toEqual(
        appBefore.filter(row => row.userId === ids.other)
      );
      expect(
        await t.query(components.presence.public.list, {
          roomToken: appToken.roomToken,
        })
      ).toEqual(appBefore.filter(row => row.userId === ids.other));
      expect((await registry()).map(row => row.roomId).sort()).toEqual(
        ['app', unlistedRoom, 'post:new', 'event:new'].sort()
      );
      // Repeating cleanup after parent/user deletion is harmless.
      const once = {
        app: await list('app'),
        retained: await list(unlistedRoom),
        registry: await registry(),
      };
      expect(
        await t.mutation(api.e2e.mutations.cleanupFixtureAttempt, args)
      ).toEqual(receipt);
      expect({
        app: await list('app'),
        retained: await list(unlistedRoom),
        registry: await registry(),
      }).toEqual(once);
      // Component room tokens are deleted, not merely left behind with an empty list.
      const replacementPost = await heartbeat(
        postRoom,
        ids.other,
        'replacement-post'
      );
      const replacementEvent = await heartbeat(
        eventRoom,
        ids.other,
        'replacement-event'
      );
      expect(replacementPost.roomToken).not.toBe(selectedPostToken.roomToken);
      expect(replacementEvent.roomToken).not.toBe(selectedEventToken.roomToken);
      const preservedApp = await heartbeat(
        'app',
        ids.other,
        'other-app-session'
      );
      expect(preservedApp.roomToken).toBe(appToken.roomToken);
      expect(preservedApp.sessionToken).toBe(otherAppToken.sessionToken);
      const preservedUnlisted = await heartbeat(
        unlistedRoom,
        ids.own,
        'owned-user-unlisted-room'
      );
      expect(preservedUnlisted.roomToken).toBe(retainedToken.roomToken);
      expect(preservedUnlisted.sessionToken).not.toBe(
        retainedToken.sessionToken
      );
    } finally {
      // Cancel heartbeat leases through the component API before restoring timers.
      // Running the component's timeout job cancels itself, which convex-test
      // cannot model as an in-progress scheduled function.
      for (const roomId of roomsToClean) {
        const users = await t.query(components.presence.public.listRoom, {
          roomId,
        });
        for (const user of users)
          await t.mutation(components.presence.public.removeRoomUser, {
            roomId,
            userId: user.userId,
          });
      }
      await t.finishInProgressScheduledFunctions();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });
  it('recovers an abandoned attempt at expiry after a failed cleanup request', async () => {
    const t = createE2ETestInstance();
    vi.useFakeTimers();
    try {
      const fixture = await t.mutation(api.e2e.mutations.createMobileFixture, {
        fixtureKey: FIXTURE_KEY,
      });
      await expect(
        t.mutation(api.e2e.mutations.cleanupFixtureAttempt, {
          fixtureKey: 'invalid',
          fixtureId: fixture.fixtureId,
        })
      ).rejects.toThrow('unavailable');
      vi.setSystemTime(Date.now() + 60 * 60 * 1000);
      await t.action(internal.e2e.mutations.recoverExpiredFixtures, {});
      expect(await t.run(ctx => ctx.db.get(fixture.personId))).toBeNull();
      expect(
        await t.mutation(api.e2e.mutations.cleanupFixtureAttempt, {
          fixtureKey: FIXTURE_KEY,
          fixtureId: fixture.fixtureId,
        })
      ).toMatchObject({ success: true, retiredAt: Date.now() });
    } finally {
      vi.useRealTimers();
    }
  });
  it('retires all session and presence pages before issuing a receipt', async () => {
    const t = createE2ETestInstance();
    const runId = 'cleanup-failure';
    vi.stubEnv('GROUPI_TEST_RUN_ID', runId);
    vi.stubEnv('GROUPI_TEST_RUN_EXPIRES_AT', String(Date.now() + 60_000));
    vi.stubEnv('GROUPI_TEST_DELIVERY_MODE', 'capture');
    try {
      const args = { fixtureKey: FIXTURE_KEY, runId };
      const fixtureId = await t.mutation(
        api.e2e.mutations.beginFixtureAttempt,
        {
          ...args,
          attemptId: 'first',
        }
      );
      const user = await t.mutation(api.e2e.mutations.createTestSession, {
        fixtureId,
        fixtureKey: FIXTURE_KEY,
        email: 'cleanup-failure@example.invalid',
        name: 'Fixture',
        username: 'cleanup-failure',
      });
      const now = Date.now();
      const addSession = (index: number) =>
        t.mutation(components.betterAuth.adapter.create, {
          input: {
            model: 'session',
            data: {
              userId: user.userId,
              token: `fixture-extra-session-${index}`,
              expiresAt: now + 60_000,
              createdAt: now,
              updatedAt: now,
            },
          },
        });
      for (let index = 0; index <= 100; index++) {
        await addSession(index);
        await t.mutation(components.presence.public.heartbeat, {
          roomId: `fixture-room-${index}`,
          userId: user.personId,
          sessionId: `fixture-presence-${index}`,
          interval: 10_000,
        });
      }

      const result = await t.action(api.e2e.mutations.cleanupFixtureRun, args);
      expect(result).toMatchObject({
        receipts: [{ attemptId: 'first', success: true }],
        unconfirmedAttemptIds: [],
      });
      expect(
        await t.query(components.betterAuth.adapter.findOne, {
          model: 'session',
          where: [{ field: 'userId', operator: 'eq', value: user.userId }],
        })
      ).toBeNull();
      expect(
        await t.query(components.presence.public.listUser, {
          userId: user.personId,
        })
      ).toEqual([]);
      expect(await t.run(ctx => ctx.db.get(user.personId))).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('continues job retirement after an attempt fails and retries it after recovery', async () => {
    const t = createE2ETestInstance();
    const runId = 'cleanup-failure';
    vi.stubEnv('GROUPI_TEST_RUN_ID', runId);
    vi.stubEnv('GROUPI_TEST_RUN_EXPIRES_AT', String(Date.now() + 60_000));
    vi.stubEnv('GROUPI_TEST_DELIVERY_MODE', 'capture');
    try {
      const args = { fixtureKey: FIXTURE_KEY, runId };
      const fixtureId = await t.mutation(
        api.e2e.mutations.beginFixtureAttempt,
        {
          ...args,
          attemptId: 'first',
        }
      );
      const user = await t.mutation(api.e2e.mutations.createTestSession, {
        fixtureId,
        fixtureKey: FIXTURE_KEY,
        email: 'cleanup-failure@example.invalid',
        name: 'Fixture',
        username: 'cleanup-failure',
      });
      const now = Date.now();
      const untrackedGroup = await t.run(ctx =>
        ctx.db.insert('groups', {
          name: 'Untracked Group',
          ownerId: user.personId,
          memberCount: 0,
          createdAt: now,
          updatedAt: now,
        })
      );
      await t.mutation(api.e2e.mutations.beginFixtureAttempt, {
        ...args,
        attemptId: 'second',
      });
      const failed = await t.action(api.e2e.mutations.cleanupFixtureRun, args);
      expect(failed).toMatchObject({
        receipts: [],
        unconfirmedAttemptIds: ['first'],
        nextCursor: expect.any(String),
      });
      expect(await t.run(ctx => ctx.db.get(user.personId))).not.toBeNull();
      const next = await t.action(api.e2e.mutations.cleanupFixtureRun, {
        ...args,
        cursor: failed.nextCursor,
      });
      expect(next.receipts).toMatchObject([{ attemptId: 'second' }]);
      await t.run(ctx => ctx.db.delete(untrackedGroup));
      const recovered = await t.action(
        api.e2e.mutations.cleanupFixtureRun,
        args
      );
      expect(recovered).toMatchObject({
        receipts: [{ attemptId: 'first', success: true }],
        unconfirmedAttemptIds: [],
      });
      expect(await t.run(ctx => ctx.db.get(user.personId))).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('scopes hosted attempts to an active capture run and retires the whole run in pages', async () => {
    const t = createE2ETestInstance();
    const args = {
      fixtureKey: FIXTURE_KEY,
      runId: 'hosted-run',
      attemptId: 'first',
    };
    vi.stubEnv('GROUPI_TEST_RUN_ID', args.runId);
    vi.stubEnv('GROUPI_TEST_RUN_EXPIRES_AT', String(Date.now() + 60_000));
    vi.stubEnv('GROUPI_TEST_DELIVERY_MODE', undefined);
    try {
      await expect(
        t.mutation(api.e2e.mutations.beginFixtureAttempt, args)
      ).rejects.toThrow('Isolated delivery');
      vi.stubEnv('GROUPI_TEST_DELIVERY_MODE', 'capture');
      const fixtureId = await t.mutation(
        api.e2e.mutations.beginFixtureAttempt,
        args
      );
      const otherId = await t.mutation(api.e2e.mutations.beginFixtureAttempt, {
        ...args,
        attemptId: 'second',
      });
      const seed = {
        fixtureKey: FIXTURE_KEY,
        email: 'hosted@example.invalid',
        name: 'Fixture',
        username: 'hosted-fixture',
      };
      const user = await t.mutation(api.e2e.mutations.createTestSession, {
        ...seed,
        fixtureId,
      });
      const session = await t.query(components.betterAuth.adapter.findOne, {
        model: 'session',
        where: [{ field: 'token', operator: 'eq', value: user.sessionToken }],
      });
      const actor = t.withIdentity({
        subject: user.userId,
        sessionId: session._id,
      });
      const groupId = await actor.mutation(api.groups.mutations.createGroup, {
        name: 'Owned test group',
      });
      const { eventId } = await actor.mutation(
        api.events.mutations.createEvent,
        { title: 'Owned test event' }
      );
      await expect(
        t.mutation(api.e2e.mutations.createTestSession, {
          ...seed,
          fixtureId: otherId,
        })
      ).rejects.toThrow('outside this fixture attempt');
      await expect(
        t.action(api.e2e.mutations.cleanupFixtureRun, {
          fixtureKey: FIXTURE_KEY,
          runId: 'other',
        })
      ).rejects.toThrow('unavailable');
      vi.stubEnv('GROUPI_TEST_RUN_EXPIRES_AT', String(Date.now() - 1));
      const first = await t.action(api.e2e.mutations.cleanupFixtureRun, {
        fixtureKey: FIXTURE_KEY,
        runId: args.runId,
      });
      expect(first.receipts).toMatchObject([
        { success: true, runId: args.runId, attemptId: 'first' },
      ]);
      expect(first.nextCursor).not.toBeNull();
      const second = await t.action(api.e2e.mutations.cleanupFixtureRun, {
        fixtureKey: FIXTURE_KEY,
        runId: args.runId,
        cursor: first.nextCursor,
      });
      expect(second.receipts).toMatchObject([
        { success: true, runId: args.runId, attemptId: 'second' },
      ]);
      if (second.nextCursor) {
        const end = await t.action(api.e2e.mutations.cleanupFixtureRun, {
          fixtureKey: FIXTURE_KEY,
          runId: args.runId,
          cursor: second.nextCursor,
        });
        expect(end).toEqual({
          nextCursor: null,
          receipts: [],
          unconfirmedAttemptIds: [],
        });
      }
      expect(
        await t.run(async ctx =>
          Promise.all([
            ctx.db.get(user.personId),
            ctx.db.get(groupId),
            ctx.db.get(eventId),
          ])
        )
      ).toEqual([null, null, null]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
