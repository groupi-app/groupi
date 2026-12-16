import { verificationAccount } from '../lib/accountVerification';
import { components } from '../_generated/api';
import { requireActiveDeliveryCapture } from '../deliveryCapture/model';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';

const lifetime = 2 * 60 * 60 * 1000;

export async function beginAttempt(
  ctx: MutationCtx,
  runId: string,
  attemptId: string
) {
  if (
    ![runId, attemptId].every(value => /^[a-zA-Z0-9_-]{1,100}$/.test(value))
  ) {
    throw new Error('Invalid fixture run or attempt identity');
  }
  const configuredRun = process.env.GROUPI_TEST_RUN_ID;
  const now = Date.now();
  const capture = configuredRun
    ? await requireActiveDeliveryCapture(ctx, runId)
    : null;
  const existing = await ctx.db
    .query('e2eFixtureAttempts')
    .withIndex('by_runId_and_attemptId', q =>
      q.eq('runId', runId).eq('attemptId', attemptId)
    )
    .unique();
  if (existing) {
    await requireAttempt(ctx, existing._id);
    return existing._id;
  }
  const expiresAt = Math.min(now + lifetime, capture?.expiresAt ?? Infinity);
  return ctx.db.insert('e2eFixtureAttempts', {
    runId,
    attemptId,
    expiresAt,
    recoveryAt: expiresAt,
    userIds: [],
    personIds: [],
    eventIds: [],
    groupIds: [],
    postIds: [],
    inviteIds: [],
    membershipIds: [],
    verificationIds: [],
  });
}

export async function requireAttempt(
  ctx: MutationCtx,
  fixtureId: Id<'e2eFixtureAttempts'>
) {
  const attempt = await ctx.db.get(fixtureId);
  if (
    !attempt ||
    attempt.retiredAt !== undefined ||
    attempt.expiresAt <= Date.now()
  ) {
    throw new Error('Fixture attempt is unavailable');
  }
  if (process.env.GROUPI_TEST_RUN_ID) {
    await requireActiveDeliveryCapture(ctx, attempt.runId);
  }
  return attempt;
}

export async function recordFixturePerson(
  ctx: MutationCtx,
  userId: string,
  personId: Id<'persons'>
) {
  const ownership = await ctx.db
    .query('e2eFixtureUsers')
    .withIndex('by_userId', q => q.eq('userId', userId))
    .unique();
  if (!ownership) return;
  const attempt = await requireAttempt(ctx, ownership.fixtureId);
  await ctx.db.patch(attempt._id, {
    personIds: appendResource(attempt.personIds, personId),
  });
}

export async function recordFixtureVerification(
  ctx: MutationCtx,
  verification: { _id: string; identifier: string; value: string }
) {
  if (process.env.E2E_TESTING !== 'true') return;
  const account = verificationAccount(verification);
  if (!account) return;
  const userId =
    account.email !== undefined
      ? (
          await ctx.runQuery(components.betterAuth.adapter.findOne, {
            model: 'user',
            where: [{ field: 'email', operator: 'eq', value: account.email }],
          })
        )?._id
      : account.userId;
  if (!userId) return;
  const ownership = await ctx.db
    .query('e2eFixtureUsers')
    .withIndex('by_userId', q => q.eq('userId', userId))
    .unique();
  if (!ownership) return;
  const attempt = await requireAttempt(ctx, ownership.fixtureId);
  await ctx.db.patch(attempt._id, {
    verificationIds: appendResource(attempt.verificationIds, verification._id),
  });
}

export function appendResource<T>(owned: T[], resource: T): T[] {
  if (owned.includes(resource)) return owned;
  if (owned.length >= 100)
    throw new Error('Fixture attempt resource limit exceeded');
  return [...owned, resource];
}

export function requireOwned<T>(owned: T[], resource: T) {
  if (!owned.includes(resource))
    throw new Error('Resource is outside this fixture attempt');
}

export function fixtureReceipt(
  attempt: Doc<'e2eFixtureAttempts'>,
  retiredAt: number
) {
  return {
    success: true as const,
    runId: attempt.runId,
    attemptId: attempt.attemptId,
    retiredAt,
  };
}

export async function recordFixtureContent(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  resource:
    | { eventId: Id<'events'> }
    | { postId: Id<'posts'> }
    | { groupId: Id<'groups'> }
) {
  if (process.env.E2E_TESTING !== 'true') return;
  const person = await ctx.db.get(personId);
  if (!person) return;
  const ownership = await ctx.db
    .query('e2eFixtureUsers')
    .withIndex('by_userId', q => q.eq('userId', person.userId))
    .unique();
  if (!ownership) return;
  const attempt = await requireAttempt(ctx, ownership.fixtureId);
  await ctx.db.patch(
    attempt._id,
    'eventId' in resource
      ? { eventIds: appendResource(attempt.eventIds, resource.eventId) }
      : 'postId' in resource
        ? { postIds: appendResource(attempt.postIds, resource.postId) }
        : { groupIds: appendResource(attempt.groupIds, resource.groupId) }
  );
}
