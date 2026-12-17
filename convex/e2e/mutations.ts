import { retireFixtureGroups } from '../groups/cleanup';
import {
  assertNoOwnedGroups,
  removeDepartingGroupMemberships,
} from '../groups/model';
import { purgePost } from '../posts/writes';
import { purgeReply } from '../replies/writes';
import { getOrComputeMemberCount } from '../lib/memberCount';
import { cascadeDeleteEventData } from '../lib/cascade';
import { Presence } from '@convex-dev/presence';
import { nextParticipationRevision } from '../events/participationRevision';
import { deletePersonApplications } from '../eventApplications/cleanup';
import { v } from 'convex/values';
import { makeSignature } from 'better-auth/crypto';
import {
  action,
  mutation,
  internalMutation,
  internalAction,
  internalQuery,
  type MutationCtx,
} from '../_generated/server';
import { components, internal } from '../_generated/api';
import {
  beginAttempt,
  requireAttempt,
  requireOwned,
  appendResource,
  fixtureReceipt,
} from './ownership';
import type { Doc, Id } from '../_generated/dataModel';

/**
 * E2E Test-Only Convex Functions
 *
 * These functions are ONLY for E2E testing. Fixture management requires both
 * an isolated deployment with E2E_TESTING enabled and a server-side fixture
 * key. They should NEVER be exposed in production.
 *
 * IMPORTANT: Set E2E_TESTING=true in your deployment environment variables
 * when running E2E tests.
 */

// Guard to prevent usage in non-test environments
const MIN_FIXTURE_KEY_LENGTH = 32;
const MOBILE_LOGIN_CODE_PREFIX = 'mobile_e2e_';
const MAGIC_LINK_FIXTURE_PREFIX = 'web_e2e_';

// Matches Better Auth 1.6.13's Magic Link hashed-token storage for fixtures.
export async function hashMagicLinkFixtureToken(
  token: string
): Promise<string> {
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token)
  );
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function assertE2EEnabled() {
  if (process.env.E2E_TESTING !== 'true') {
    throw new Error('E2E fixtures are unavailable');
  }
}

function fixtureKeysMatch(provided: string, expected: string): boolean {
  if (provided.length !== expected.length) return false;

  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= provided.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

function assertFixtureAccess(fixtureKey: string) {
  assertE2EEnabled();

  const configuredKey = process.env.E2E_FIXTURE_KEY;
  if (
    !configuredKey ||
    configuredKey.length < MIN_FIXTURE_KEY_LENGTH ||
    !fixtureKeysMatch(fixtureKey, configuredKey)
  ) {
    throw new Error('E2E fixtures are unavailable');
  }
}

function createOpaqueToken(prefix: string): string {
  return `${prefix}${crypto.randomUUID()}_${crypto.randomUUID()}`;
}

const mobileFixtureResult = v.object({
  fixtureId: v.id('e2eFixtureAttempts'),
  loginCode: v.string(),
  userId: v.string(),
  personId: v.id('persons'),
  eventId: v.id('events'),
  membershipId: v.id('memberships'),
  postId: v.id('posts'),
  eventTitle: v.string(),
  postTitle: v.string(),
});

/**
 * Create the complete, isolated fixture used by the authenticated native E2E
 * flow. The reusable fixture key remains on the test runner; only a short-lived
 * one-time login code is returned to Maestro and opened by the app.
 */
export const createMobileFixture = mutation({
  args: { fixtureKey: v.string() },
  returns: mobileFixtureResult,
  handler: async (ctx, { fixtureKey }) => {
    assertFixtureAccess(fixtureKey);

    const fixtureId = await beginAttempt(
      ctx,
      process.env.GROUPI_TEST_RUN_ID ?? 'native',
      crypto.randomUUID()
    );
    const { expiresAt } = await requireAttempt(ctx, fixtureId);
    const now = Date.now();
    const uniqueSuffix = crypto.randomUUID().replaceAll('-', '');
    const email = `mobile-e2e-${uniqueSuffix}@example.invalid`;
    const username = `mobile_e2e_${uniqueSuffix.slice(0, 16)}`;
    const eventTitle = `Mobile E2E Event ${uniqueSuffix.slice(0, 8)}`;
    const postTitle = 'Welcome to the mobile E2E event';
    const sessionToken = createOpaqueToken('e2e_session_');
    const loginCode = createOpaqueToken(MOBILE_LOGIN_CODE_PREFIX);

    const user = await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: 'user',
        data: {
          email,
          name: 'Mobile E2E User',
          username,
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        },
      },
    });
    const userId = user._id as string;

    const personId = await ctx.db.insert('persons', {
      userId,
      bio: 'Isolated native E2E fixture',
      updatedAt: now,
    });
    await ctx.db.insert('personSettings', { personId, updatedAt: now });

    await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: 'session',
        data: {
          userId,
          token: sessionToken,
          expiresAt: Math.min(expiresAt, now + 30 * 60 * 1000),
          createdAt: now,
          updatedAt: now,
          ipAddress: '127.0.0.1',
          userAgent: 'Maestro native E2E',
        },
      },
    });

    const eventId = await ctx.db.insert('events', {
      title: eventTitle,
      description: 'Created automatically for an isolated mobile E2E run.',
      location: 'Groupi Test Lab',
      creatorId: personId,
      potentialDateTimes: [],
      chosenDateTime: now + 7 * 24 * 60 * 60 * 1000,
      memberCount: 1,
      createdAt: now,
      updatedAt: now,
      timezone: 'UTC',
    });
    const membershipId = await ctx.db.insert('memberships', {
      participationRevision: await nextParticipationRevision(
        ctx,
        eventId,
        personId
      ),
      personId,
      eventId,
      role: 'ORGANIZER',
      rsvpStatus: 'YES',
      updatedAt: now,
    });
    const postId = await ctx.db.insert('posts', {
      title: postTitle,
      content:
        '<p>This seeded post verifies authenticated event and discussion navigation.</p>',
      authorId: personId,
      eventId,
      membershipId,
      updatedAt: now,
    });

    const verification = await ctx.runMutation(
      components.betterAuth.adapter.create,
      {
        input: {
          model: 'verification',
          data: {
            identifier: loginCode,
            value: JSON.stringify({
              kind: 'mobile-e2e-session',
              sessionToken,
              userId,
              eventId,
            }),
            expiresAt: Math.min(expiresAt, now + 5 * 60 * 1000),
            createdAt: now,
            updatedAt: now,
          },
        },
      }
    );

    await ctx.db.patch(fixtureId, {
      userIds: [userId],
      personIds: [personId],
      eventIds: [eventId],
      postIds: [postId],
      membershipIds: [membershipId],
      verificationIds: [String(verification._id)],
    });
    await ctx.db.insert('e2eFixtureUsers', { fixtureId, userId, email });
    return {
      fixtureId,
      loginCode,
      userId,
      personId,
      eventId,
      membershipId,
      postId,
      eventTitle,
      postTitle,
    };
  },
});

/**
 * Exchange a short-lived login code for a signed Better Auth cookie exactly
 * once. This endpoint intentionally does not accept the reusable fixture key:
 * the native app only ever receives the one-time code.
 */
export const redeemMobileFixture = mutation({
  args: { loginCode: v.string() },
  returns: v.object({ cookieHeader: v.string(), eventId: v.id('events') }),
  handler: async (ctx, { loginCode }) => {
    assertE2EEnabled();
    if (
      !loginCode.startsWith(MOBILE_LOGIN_CODE_PREFIX) ||
      loginCode.length > 200
    ) {
      throw new Error('Invalid or expired E2E login code');
    }

    const verification = await ctx.runQuery(
      components.betterAuth.adapter.findOne,
      {
        model: 'verification',
        where: [{ field: 'identifier', operator: 'eq', value: loginCode }],
      }
    );
    if (!verification || Number(verification.expiresAt) <= Date.now()) {
      throw new Error('Invalid or expired E2E login code');
    }

    let payload: {
      kind?: unknown;
      sessionToken?: unknown;
      userId?: unknown;
      eventId?: unknown;
    };
    try {
      payload = JSON.parse(String(verification.value));
    } catch {
      throw new Error('Invalid or expired E2E login code');
    }

    if (
      payload.kind !== 'mobile-e2e-session' ||
      typeof payload.sessionToken !== 'string' ||
      typeof payload.userId !== 'string' ||
      typeof payload.eventId !== 'string'
    ) {
      throw new Error('Invalid or expired E2E login code');
    }

    const { userId } = payload;
    const ownership = await ctx.db
      .query('e2eFixtureUsers')
      .withIndex('by_userId', q => q.eq('userId', userId))
      .unique();
    if (!ownership) throw new Error('Invalid or expired E2E login code');
    const attempt = await requireAttempt(ctx, ownership.fixtureId);
    requireOwned(attempt.verificationIds, String(verification._id));

    const session = await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: 'session',
      where: [{ field: 'token', operator: 'eq', value: payload.sessionToken }],
    });
    if (
      !session ||
      session.userId !== payload.userId ||
      Number(session.expiresAt) <= Date.now()
    ) {
      throw new Error('Invalid or expired E2E login code');
    }

    const eventId = ctx.db.normalizeId('events', payload.eventId);
    if (!eventId || !(await ctx.db.get(eventId))) {
      throw new Error('Invalid or expired E2E login code');
    }

    requireOwned(attempt.eventIds, eventId);
    const authSecret = process.env.BETTER_AUTH_SECRET;
    if (!authSecret) throw new Error('E2E fixtures are unavailable');

    await ctx.runMutation(components.betterAuth.adapter.deleteOne, {
      input: {
        model: 'verification',
        where: [
          { field: '_id', operator: 'eq', value: verification._id as string },
        ],
      },
    });

    const signature = await makeSignature(payload.sessionToken, authSecret);
    const signedToken = encodeURIComponent(
      `${payload.sessionToken}.${signature}`
    );
    const secure = (process.env.SITE_URL ?? '').startsWith('https://');
    const cookieName = `${secure ? '__Secure-' : ''}better-auth.session_token`;

    return {
      cookieHeader: `${cookieName}=${signedToken}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`,
      eventId,
    };
  },
});

/**
 * Create a test user session.
 * Creates a real Better Auth user, session, and person record.
 * @param skipPerson - If true, skips creating person record (for onboarding tests)
 */
export const createTestSession = mutation({
  args: {
    fixtureKey: v.string(),
    fixtureId: v.id('e2eFixtureAttempts'),
    email: v.string(),
    name: v.string(),
    username: v.string(),
    skipPerson: v.optional(v.boolean()),
  },
  returns: v.object({
    userId: v.string(),
    personId: v.union(v.null(), v.string()),
    sessionToken: v.string(),
  }),
  handler: async (ctx, args) => {
    assertFixtureAccess(args.fixtureKey);

    const attempt = await requireAttempt(ctx, args.fixtureId);
    if (!/@(?:example\.(invalid|com)|test\.groupi\.gg)$/.test(args.email))
      throw new Error('Fixture email must use a reserved domain');
    const now = Date.now();

    // Check if user already exists
    const existingUser = await ctx.runQuery(
      components.betterAuth.adapter.findOne,
      {
        model: 'user',
        where: [{ field: 'email', operator: 'eq', value: args.email }],
      }
    );

    let userId: string;

    if (existingUser) {
      userId = existingUser._id as string;
      requireOwned(attempt.userIds, userId);
    } else {
      // Create a real Better Auth user using the adapter
      const userResult = await ctx.runMutation(
        components.betterAuth.adapter.create,
        {
          input: {
            model: 'user',
            data: {
              email: args.email,
              name: args.name,
              username: args.username,
              emailVerified: true,
              createdAt: now,
              updatedAt: now,
            },
          },
        }
      );
      userId = userResult._id as string;
      await ctx.db.insert('e2eFixtureUsers', {
        fixtureId: attempt._id,
        userId,
        email: args.email,
      });
      await ctx.db.patch(attempt._id, {
        userIds: appendResource(attempt.userIds, userId),
      });
    }

    let personId: string | null = null;

    // Only create person record if not skipping (default behavior)
    if (!args.skipPerson) {
      // Check if person already exists for this user
      const existingPerson = await ctx.db
        .query('persons')
        .withIndex('by_user_id', q => q.eq('userId', userId))
        .first();

      let personIdRaw: Id<'persons'>;

      if (existingPerson) {
        personIdRaw = existingPerson._id;
      } else {
        // Create person record
        personIdRaw = await ctx.db.insert('persons', {
          userId,
          bio: 'E2E Test User',
          updatedAt: now,
        });

        // Create person settings
        await ctx.db.insert('personSettings', {
          personId: personIdRaw,
          updatedAt: now,
        });
      }
      await ctx.db.patch(attempt._id, {
        personIds: appendResource(attempt.personIds, personIdRaw),
      });
      personId = personIdRaw;
    }

    // Generate a real session token
    const sessionToken = createOpaqueToken('e2e_session_');

    // Create a real Better Auth session
    await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: 'session',
        data: {
          userId,
          token: sessionToken,
          expiresAt: attempt.expiresAt,
          createdAt: now,
          updatedAt: now,
          ipAddress: '127.0.0.1',
          userAgent: 'Playwright E2E Test',
        },
      },
    });

    return {
      userId,
      personId,
      sessionToken,
    };
  },
});

/**
 * Create a magic link token directly without sending email.
 * This bypasses the email sending entirely for E2E tests.
 */
export const createMagicLinkToken = mutation({
  args: {
    fixtureKey: v.string(),
    fixtureId: v.id('e2eFixtureAttempts'),
    email: v.string(),
  },
  returns: v.object({ token: v.string(), url: v.string() }),
  handler: async (ctx, { fixtureKey, email, fixtureId }) => {
    assertFixtureAccess(fixtureKey);

    const attempt = await requireAttempt(ctx, fixtureId);
    const user = await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: 'user',
      where: [{ field: 'email', operator: 'eq', value: email }],
    });
    requireOwned(attempt.userIds, String(user?._id));
    const now = Date.now();

    const token = createOpaqueToken(MAGIC_LINK_FIXTURE_PREFIX);

    // The link carries the original token; Better Auth looks up its hash.
    const verification = await ctx.runMutation(
      components.betterAuth.adapter.create,
      {
        input: {
          model: 'verification',
          data: {
            identifier: await hashMagicLinkFixtureToken(token),
            value: JSON.stringify({ email }),
            expiresAt: Math.min(attempt.expiresAt, now + 15 * 60 * 1000),
            createdAt: now,
            updatedAt: now,
          },
        },
      }
    );

    await ctx.db.patch(fixtureId, {
      verificationIds: appendResource(
        attempt.verificationIds,
        String(verification._id)
      ),
    });
    const baseUrl = process.env.SITE_URL || 'http://localhost:3000';
    return {
      token,
      url: `${baseUrl}/api/auth/magic-link/verify?token=${token}`,
    };
  },
});

/**
 * Seed a test event.
 */
export const seedEvent = mutation({
  args: {
    fixtureKey: v.string(),
    fixtureId: v.id('e2eFixtureAttempts'),
    creatorPersonId: v.string(),
    title: v.string(),
    description: v.optional(v.string()),
    location: v.optional(v.string()),
    chosenDateTime: v.optional(v.number()),
  },
  returns: v.object({ eventId: v.string(), membershipId: v.string() }),
  handler: async (ctx, args) => {
    assertFixtureAccess(args.fixtureKey);

    const attempt = await requireAttempt(ctx, args.fixtureId);
    const now = Date.now();
    const personId = args.creatorPersonId as Id<'persons'>;

    requireOwned(attempt.personIds, personId);
    // Create event
    const eventId = await ctx.db.insert('events', {
      title: args.title,
      description: args.description || 'E2E Test Event',
      location: args.location || 'Test Location',
      creatorId: personId,
      potentialDateTimes: [],
      chosenDateTime: args.chosenDateTime,
      memberCount: 1,
      createdAt: now,
      updatedAt: now,
      timezone: 'UTC',
    });

    // Create organizer membership
    const membershipId = await ctx.db.insert('memberships', {
      participationRevision: await nextParticipationRevision(
        ctx,
        eventId,
        personId
      ),
      personId,
      eventId,
      role: 'ORGANIZER',
      rsvpStatus: 'YES',
      updatedAt: now,
    });

    await ctx.db.patch(attempt._id, {
      eventIds: appendResource(attempt.eventIds, eventId),
      membershipIds: appendResource(attempt.membershipIds, membershipId),
    });
    return {
      eventId: eventId.toString(),
      membershipId: membershipId.toString(),
    };
  },
});

/**
 * Seed a test post.
 */
export const seedPost = mutation({
  args: {
    fixtureKey: v.string(),
    fixtureId: v.id('e2eFixtureAttempts'),
    eventId: v.string(),
    authorPersonId: v.string(),
    title: v.string(),
    content: v.string(),
  },
  returns: v.object({ postId: v.string() }),
  handler: async (ctx, args) => {
    assertFixtureAccess(args.fixtureKey);

    const attempt = await requireAttempt(ctx, args.fixtureId);
    const now = Date.now();
    const eventId = args.eventId as Id<'events'>;
    const authorId = args.authorPersonId as Id<'persons'>;

    requireOwned(attempt.eventIds, eventId);
    requireOwned(attempt.personIds, authorId);
    // Find the author's membership
    const membership = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', authorId).eq('eventId', eventId)
      )
      .first();

    // Create post
    const postId = await ctx.db.insert('posts', {
      title: args.title,
      content: args.content,
      authorId,
      eventId,
      membershipId: membership?._id,
      updatedAt: now,
    });

    await ctx.db.patch(attempt._id, {
      postIds: appendResource(attempt.postIds, postId),
    });
    return {
      postId: postId.toString(),
    };
  },
});

/**
 * Seed a test invite.
 */
export const seedInvite = mutation({
  args: {
    fixtureKey: v.string(),
    fixtureId: v.id('e2eFixtureAttempts'),
    eventId: v.string(),
    creatorMembershipId: v.string(),
    name: v.optional(v.string()),
    maxUses: v.optional(v.number()),
  },
  returns: v.object({ inviteId: v.string(), inviteToken: v.string() }),
  handler: async (ctx, args) => {
    assertFixtureAccess(args.fixtureKey);

    const attempt = await requireAttempt(ctx, args.fixtureId);
    const now = Date.now();
    const eventId = args.eventId as Id<'events'>;
    const createdById = args.creatorMembershipId as Id<'memberships'>;

    requireOwned(attempt.eventIds, eventId);
    requireOwned(attempt.membershipIds, createdById);
    if ((await ctx.db.get(createdById))?.eventId !== eventId) {
      throw new Error('Fixture membership is outside this event');
    }
    // Generate invite token
    const token = `e2e_invite_${now}_${Math.random().toString(36).slice(2)}`;

    const inviteId = await ctx.db.insert('invites', {
      eventId,
      createdById,
      token,
      name: args.name,
      maxUses: args.maxUses,
      usesRemaining: args.maxUses,
      usesTotal: 0,
      updatedAt: now,
    });

    await ctx.db.patch(attempt._id, {
      inviteIds: appendResource(attempt.inviteIds, inviteId),
    });
    return {
      inviteId: inviteId.toString(),
      inviteToken: token,
    };
  },
});

/**
 * Seed a test membership.
 */
export const seedMembership = mutation({
  args: {
    fixtureKey: v.string(),
    fixtureId: v.id('e2eFixtureAttempts'),
    personId: v.string(),
    eventId: v.string(),
    role: v.union(
      v.literal('ORGANIZER'),
      v.literal('MODERATOR'),
      v.literal('ATTENDEE')
    ),
    rsvpStatus: v.union(
      v.literal('YES'),
      v.literal('MAYBE'),
      v.literal('NO'),
      v.literal('PENDING')
    ),
  },
  returns: v.object({ membershipId: v.string() }),
  handler: async (ctx, args) => {
    assertFixtureAccess(args.fixtureKey);

    const attempt = await requireAttempt(ctx, args.fixtureId);
    const now = Date.now();
    const personId = args.personId as Id<'persons'>;
    const eventId = args.eventId as Id<'events'>;

    requireOwned(attempt.eventIds, eventId);
    requireOwned(attempt.personIds, personId);
    // Check if membership already exists
    const existing = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', personId).eq('eventId', eventId)
      )
      .first();

    if (existing) {
      requireOwned(attempt.membershipIds, existing._id);
      return {
        membershipId: existing._id.toString(),
      };
    }

    const membershipId = await ctx.db.insert('memberships', {
      participationRevision: await nextParticipationRevision(
        ctx,
        eventId,
        personId
      ),
      personId,
      eventId,
      role: args.role,
      rsvpStatus: args.rsvpStatus,
      updatedAt: now,
    });

    const event = await ctx.db.get(eventId);
    if (event) {
      await ctx.db.patch(eventId, {
        memberCount: (event.memberCount ?? 0) + 1,
      });
    }

    await ctx.db.patch(attempt._id, {
      membershipIds: appendResource(attempt.membershipIds, membershipId),
    });
    return {
      membershipId: membershipId.toString(),
    };
  },
});

const fixtureIdArg = { fixtureId: v.id('e2eFixtureAttempts') };
const receiptValidator = v.object({
  success: v.literal(true),
  runId: v.string(),
  attemptId: v.string(),
  retiredAt: v.number(),
});

export const beginFixtureAttempt = mutation({
  args: { fixtureKey: v.string(), runId: v.string(), attemptId: v.string() },
  returns: v.id('e2eFixtureAttempts'),
  handler: async (ctx, { fixtureKey, runId, attemptId }) => {
    assertFixtureAccess(fixtureKey);
    return beginAttempt(ctx, runId, attemptId);
  },
});

const fixturePresence = new Presence(components.presence);

async function removeFixtureRoom(ctx: MutationCtx, roomId: string) {
  // Revoke the backing token before removing its application authorization.
  await fixturePresence.removeRoom(ctx, roomId);
  const access = await ctx.db
    .query('presenceRoomAccess')
    .withIndex('by_roomId', q => q.eq('roomId', roomId))
    .collect();
  for (const row of access) await ctx.db.delete(row._id);
}

async function retireAuthRecord(
  ctx: MutationCtx,
  model: 'user' | 'verification',
  id: string
) {
  const where = [{ field: '_id' as const, operator: 'eq' as const, value: id }];
  if (
    await ctx.runQuery(components.betterAuth.adapter.findOne, { model, where })
  ) {
    await ctx.runMutation(components.betterAuth.adapter.deleteOne, {
      input: { model, where },
    });
    if (
      await ctx.runQuery(components.betterAuth.adapter.findOne, {
        model,
        where,
      })
    ) {
      throw new Error('Fixture authentication retirement was incomplete');
    }
  }
}

async function retireAttempt(
  ctx: MutationCtx,
  attempt: Doc<'e2eFixtureAttempts'>
) {
  if (attempt.retiredAt !== undefined)
    return fixtureReceipt(attempt, attempt.retiredAt);
  // The ownership row and the writes below commit together. Any failed
  // postcondition rolls back retirement and leaves the attempt recoverable.
  for (const id of attempt.verificationIds)
    await retireAuthRecord(ctx, 'verification', id);
  const users = await ctx.db
    .query('e2eFixtureUsers')
    .withIndex('by_fixtureId', q => q.eq('fixtureId', attempt._id))
    .collect();
  for (const userId of attempt.userIds) {
    for (const model of ['session', 'account', 'passkey', 'apikey'] as const) {
      const where = [
        { field: 'userId' as const, operator: 'eq' as const, value: userId },
      ];
      const removedIds = new Set<string>();
      // Deleting a page exposes the next page at the start of the index.
      while (true) {
        const { page } = await ctx.runQuery(
          components.betterAuth.adapter.findMany,
          {
            model,
            where,
            paginationOpts: { cursor: null, numItems: 100 },
          }
        );
        if (!page.length) break;
        for (const row of page) {
          const id = String(row._id);
          if (removedIds.has(id)) throw new Error('Fixture credentials remain');
          await ctx.runMutation(components.betterAuth.adapter.deleteOne, {
            input: {
              model,
              where: [{ field: '_id', operator: 'eq', value: id }],
            },
          });
          removedIds.add(id);
        }
      }
    }
    await retireAuthRecord(ctx, 'user', userId);
  }

  const postIds = new Set(attempt.postIds);
  for (const personId of attempt.personIds) {
    for (const post of await ctx.db
      .query('posts')
      .withIndex('by_author', q => q.eq('authorId', personId))
      .collect()) {
      postIds.add(post._id);
    }
    for (const reply of await ctx.db
      .query('replies')
      .withIndex('by_author', q => q.eq('authorId', personId))
      .collect()) {
      await purgeReply(ctx, reply._id);
    }
  }
  for (const eventId of attempt.eventIds) {
    for (const post of await ctx.db
      .query('posts')
      .withIndex('by_event', q => q.eq('eventId', eventId))
      .collect()) {
      postIds.add(post._id);
    }
  }
  for (const postId of postIds) {
    await removeFixtureRoom(ctx, `post:${postId}`);
    await purgePost(ctx, postId);
  }
  for (const eventId of attempt.eventIds) {
    await removeFixtureRoom(ctx, `event:${eventId}`);
    const reminders = await ctx.db
      .query('eventReminders')
      .withIndex('by_event', q => q.eq('eventId', eventId))
      .collect();
    for (const row of reminders) await ctx.db.delete(row._id);
    const event = await ctx.db.get(eventId);
    if (event?.imageStorageId) await ctx.storage.delete(event.imageStorageId);
    await cascadeDeleteEventData(ctx, eventId);
  }
  await retireFixtureGroups(ctx, attempt);
  for (const groupId of attempt.groupIds) {
    const departures = ctx.db
      .query('groupMembershipDepartures')
      .withIndex('by_groupId_and_personId', q => q.eq('groupId', groupId));
    for await (const departure of departures)
      await ctx.db.delete(departure._id);
  }
  for (const inviteId of attempt.inviteIds) {
    if (await ctx.db.get(inviteId)) await ctx.db.delete(inviteId);
  }
  const membershipIds = new Set(attempt.membershipIds);
  for (const personId of attempt.personIds) {
    const memberships = await ctx.db
      .query('memberships')
      .withIndex('by_person', q => q.eq('personId', personId))
      .collect();
    for (const membership of memberships) membershipIds.add(membership._id);
  }
  for (const membershipId of membershipIds) {
    const availability = await ctx.db
      .query('availabilities')
      .withIndex('by_membership', q => q.eq('membershipId', membershipId))
      .collect();
    const invites = await ctx.db
      .query('invites')
      .withIndex('by_creator', q => q.eq('createdById', membershipId))
      .collect();
    for (const row of [...availability, ...invites])
      await ctx.db.delete(row._id);
    const membership = await ctx.db.get(membershipId);
    if (membership) {
      const event = await ctx.db.get(membership.eventId);
      const priorCount = event
        ? await getOrComputeMemberCount(ctx, event._id, event)
        : 0;
      await ctx.db.delete(membershipId);
      if (event)
        await ctx.db.patch(event._id, {
          memberCount:
            event.category === 'GROUP'
              ? await getOrComputeMemberCount(ctx, event._id, event)
              : Math.max(0, priorCount - 1),
        });
    }
  }
  for (const personId of attempt.personIds) {
    const removedRoomIds = new Set<string>();
    while (true) {
      const rooms = await fixturePresence.listUser(ctx, personId, false, 100);
      if (!rooms.length) break;
      for (const { roomId } of rooms) {
        if (removedRoomIds.has(roomId))
          throw new Error('Fixture room participation remains');
        await fixturePresence.removeRoomUser(ctx, roomId, personId);
        removedRoomIds.add(roomId);
      }
    }
    for (const table of [
      'personPresence',
      'themePreferences',
      'customThemes',
      'mutedEvents',
      'mutedPosts',
      'reminderOptOuts',
      'addonOptOuts',
    ] as const) {
      for (const row of await ctx.db
        .query(table)
        .withIndex('by_person', q => q.eq('personId', personId))
        .collect()) {
        await ctx.db.delete(row._id);
      }
    }
    const pushTokens = await ctx.db
      .query('pushTokens')
      .withIndex('by_person', q => q.eq('personId', personId))
      .collect();
    for (const token of pushTokens) {
      const deliveries = await ctx.db
        .query('pushDeliveries')
        .withIndex('by_push_token', q => q.eq('pushTokenId', token._id))
        .collect();
      for (const delivery of deliveries) await ctx.db.delete(delivery._id);
      await ctx.db.delete(token._id);
    }
    const settings = await ctx.db
      .query('personSettings')
      .withIndex('by_person', q => q.eq('personId', personId))
      .collect();
    for (const setting of settings) {
      const methods = await ctx.db
        .query('notificationMethods')
        .withIndex('by_settings', q => q.eq('settingsId', setting._id))
        .collect();
      for (const method of methods) {
        const notifications = await ctx.db
          .query('notificationSettings')
          .withIndex('by_method', q => q.eq('methodId', method._id))
          .collect();
        for (const row of notifications) await ctx.db.delete(row._id);
        await ctx.db.delete(method._id);
      }
      await ctx.db.delete(setting._id);
    }
    const notifications = await ctx.db
      .query('notifications')
      .withIndex('by_person', q => q.eq('personId', personId))
      .collect();
    for (const row of notifications) {
      const deliveries = await ctx.db
        .query('pushDeliveries')
        .withIndex('by_notification', q => q.eq('notificationId', row._id))
        .collect();
      for (const delivery of deliveries) await ctx.db.delete(delivery._id);
      await ctx.db.delete(row._id);
    }
    await deletePersonApplications(ctx, personId);
    await assertNoOwnedGroups(ctx, personId);
    await removeDepartingGroupMemberships(ctx, personId);
    if (await ctx.db.get(personId)) await ctx.db.delete(personId);
  }
  for (const id of [
    ...attempt.personIds,
    ...attempt.eventIds,
    ...attempt.groupIds,
    ...postIds,
    ...attempt.inviteIds,
    ...membershipIds,
  ]) {
    if (await ctx.db.get(id)) throw new Error('Fixture data remains');
  }
  for (const groupId of attempt.groupIds) {
    if (
      await ctx.db
        .query('groupMembershipDepartures')
        .withIndex('by_groupId_and_personId', q => q.eq('groupId', groupId))
        .first()
    ) {
      throw new Error('Fixture Group departures remain');
    }
  }
  for (const user of users) await ctx.db.delete(user._id);
  const retiredAt = Date.now();
  await ctx.db.patch(attempt._id, {
    retiredAt,
    recoveryAt: undefined,
    userIds: [],
    personIds: [],
    eventIds: [],
    groupIds: [],
    postIds: [],
    inviteIds: [],
    membershipIds: [],
    verificationIds: [],
  });
  return fixtureReceipt(attempt, retiredAt);
}

export const cleanupFixtureAttempt = mutation({
  args: { fixtureKey: v.string(), ...fixtureIdArg },
  returns: receiptValidator,
  handler: async (ctx, { fixtureKey, fixtureId }) => {
    assertFixtureAccess(fixtureKey);
    const attempt = await ctx.db.get(fixtureId);
    if (
      !attempt ||
      (process.env.GROUPI_TEST_RUN_ID &&
        process.env.GROUPI_TEST_RUN_ID !== attempt.runId)
    ) {
      throw new Error('Fixture attempt is unavailable');
    }
    return retireAttempt(ctx, attempt);
  },
});

export const listExpiredAttempts = internalQuery({
  args: { now: v.number() },
  returns: v.array(v.id('e2eFixtureAttempts')),
  handler: async (ctx, { now }) => {
    const attempts = await ctx.db
      .query('e2eFixtureAttempts')
      .withIndex('by_recoveryAt', q =>
        q.gt('recoveryAt', undefined).lte('recoveryAt', now)
      )
      .take(10);
    return attempts.map(row => row._id);
  },
});

export const recoverFixtureAttempt = internalMutation({
  args: fixtureIdArg,
  returns: v.null(),
  handler: async (ctx, { fixtureId }) => {
    const attempt = await ctx.db.get(fixtureId);
    if (attempt && attempt.expiresAt <= Date.now())
      await retireAttempt(ctx, attempt);
    return null;
  },
});

export const deferFixtureRecovery = internalMutation({
  args: fixtureIdArg,
  returns: v.null(),
  handler: async (ctx, { fixtureId }) => {
    const attempt = await ctx.db.get(fixtureId);
    if (attempt && attempt.retiredAt === undefined) {
      await ctx.db.patch(fixtureId, {
        recoveryAt: Date.now() + 30 * 60 * 1000,
      });
    }
    return null;
  },
});

export const recoverExpiredFixtures = internalAction({
  args: {},
  returns: v.null(),
  handler: async ctx => {
    const ids = await ctx.runQuery(internal.e2e.mutations.listExpiredAttempts, {
      now: Date.now(),
    });
    for (const fixtureId of ids) {
      try {
        await ctx.runMutation(internal.e2e.mutations.recoverFixtureAttempt, {
          fixtureId,
        });
      } catch {
        console.error(
          'Fixture recovery incomplete. Retrying at a later interval.'
        );
        await ctx.runMutation(internal.e2e.mutations.deferFixtureRecovery, {
          fixtureId,
        });
      }
    }
    return null;
  },
});

const runCleanupArgs = {
  runId: v.string(),
  cursor: v.optional(v.union(v.string(), v.null())),
};
const runCleanupResult = v.object({
  receipts: v.array(receiptValidator),
  unconfirmedAttemptIds: v.array(v.string()),
  nextCursor: v.union(v.string(), v.null()),
});

export const listFixtureRunAttempts = internalQuery({
  args: runCleanupArgs,
  handler: async (ctx, { runId, cursor }) => {
    if (process.env.GROUPI_TEST_RUN_ID !== runId)
      throw new Error('Fixture run is unavailable');
    const attempts = await ctx.db
      .query('e2eFixtureAttempts')
      .withIndex('by_runId_and_attemptId', q => q.eq('runId', runId))
      .paginate({ cursor: cursor ?? null, numItems: 1 });
    return {
      attempts: attempts.page.map(({ _id, attemptId }) => ({ _id, attemptId })),
      nextCursor: attempts.isDone ? null : attempts.continueCursor,
    };
  },
});

export const retireFixtureRunAttempt = internalMutation({
  args: { runId: v.string(), ...fixtureIdArg },
  returns: receiptValidator,
  handler: async (ctx, { runId, fixtureId }) => {
    const attempt = await ctx.db.get(fixtureId);
    if (
      !attempt ||
      attempt.runId !== runId ||
      process.env.GROUPI_TEST_RUN_ID !== runId
    )
      throw new Error('Fixture run is unavailable');
    return retireAttempt(ctx, attempt);
  },
});

export const cleanupFixtureRun = action({
  args: { fixtureKey: v.string(), ...runCleanupArgs },
  returns: runCleanupResult,
  handler: async (
    ctx,
    { fixtureKey, runId, cursor }
  ): Promise<{
    receipts: Array<ReturnType<typeof fixtureReceipt>>;
    unconfirmedAttemptIds: string[];
    nextCursor: string | null;
  }> => {
    assertFixtureAccess(fixtureKey);
    const { attempts, nextCursor } = await ctx.runQuery(
      internal.e2e.mutations.listFixtureRunAttempts,
      { runId, cursor }
    );
    const receipts = [];
    const unconfirmedAttemptIds = [];
    for (const { _id, attemptId } of attempts) {
      try {
        receipts.push(
          await ctx.runMutation(
            internal.e2e.mutations.retireFixtureRunAttempt,
            {
              runId,
              fixtureId: _id,
            }
          )
        );
      } catch {
        unconfirmedAttemptIds.push(attemptId);
      }
    }
    return { receipts, unconfirmedAttemptIds, nextCursor };
  },
});
