import { expect, it, vi } from 'vitest';
import { internal } from '../_generated/api';
import { createTestInstance, createTestUser } from './test_helpers';

const evidence = vi.hoisted(() => ({ reviewedPresenceDigest: '' }));
vi.mock('../e2e/historicalPresenceEvidence', () => evidence);

const cleanup = internal.e2e.historicalPresence.cleanupReviewedOrphan;

it('previews and retires only the exact reviewed orphan on staging and can be repeated', async () => {
  const t = createTestInstance();
  const fixture = await createTestUser(t, 'historical-fixture');
  const other = await createTestUser(t, 'historical-unrelated');
  const { rowId, otherRowId } = await t.run(async ctx => ({
    rowId: await ctx.db.insert('personPresence', {
      personId: fixture.personId,
      lastSeen: 1,
    }),
    otherRowId: await ctx.db.insert('personPresence', {
      personId: other.personId,
      lastSeen: 1,
    }),
  }));
  const pair = { rowId, personId: fixture.personId };
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify([rowId, fixture.personId]))
  );
  evidence.reviewedPresenceDigest = Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
  vi.stubEnv('CONVEX_CLOUD_URL', 'https://other.convex.cloud');
  try {
    await expect(t.mutation(cleanup, { ...pair, apply: true })).rejects.toThrow(
      'Historical cleanup requires the reviewed staging deployment'
    );
    vi.stubEnv('CONVEX_CLOUD_URL', 'https://zany-rooster-824.convex.cloud');
    await expect(
      t.mutation(cleanup, { ...pair, rowId: otherRowId, apply: true })
    ).rejects.toThrow('Presence records require reviewed fixture ownership');
    expect(await t.mutation(cleanup, { ...pair, apply: true })).toBe(
      'profilePresent'
    );
    await t.run(ctx => ctx.db.delete('persons', fixture.personId));
    expect(await t.mutation(cleanup, { ...pair, apply: false })).toBe(
      'attributable'
    );
    expect(
      await t.run(ctx => ctx.db.query('personPresence').collect())
    ).toHaveLength(2);
    expect(await t.mutation(cleanup, { ...pair, apply: true })).toBe('removed');
    expect(await t.mutation(cleanup, { ...pair, apply: true })).toBe(
      'alreadyAbsent'
    );
    expect(
      await t.run(ctx => ctx.db.query('personPresence').collect())
    ).toMatchObject([
      { _id: otherRowId, personId: other.personId, lastSeen: 1 },
    ]);
  } finally {
    vi.unstubAllEnvs();
  }
});
