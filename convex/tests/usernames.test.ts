import { expect, it } from 'vitest';
import { api } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

it('normalizes username claims and allows only one concurrent writer', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const alice = await createAuthAccount(t, 'alice');
  const bob = await createAuthAccount(t, 'bob');
  const { checkUsernameAvailability } = api.users.queries;
  const { completeOnboarding, updateUserProfile } = api.users.mutations;
  expect(
    await alice.auth.query(checkUsernameAvailability, { username: ' ALICE ' })
  ).toMatchObject({ available: true });
  expect(
    await bob.auth.query(checkUsernameAvailability, { username: ' ALICE ' })
  ).toMatchObject({ available: false });

  for (const username of ['ab', 'a'.repeat(51), 'a.b', 'Key']) {
    expect(
      await t.query(checkUsernameAvailability, { username })
    ).toMatchObject({ available: false });
    await expect(
      alice.auth.mutation(completeOnboarding, { username })
    ).rejects.toThrow('Username');
    await expect(
      alice.auth.mutation(updateUserProfile, { username })
    ).rejects.toThrow('Username');
  }

  for (const username of [' A_- ', 'A'.repeat(50)]) {
    await alice.auth.mutation(updateUserProfile, { username });
    expect(
      await alice.auth.query(checkUsernameAvailability, { username })
    ).toMatchObject({ available: true });
    expect(
      await bob.auth.query(checkUsernameAvailability, { username })
    ).toMatchObject({ available: false });
  }
  const claims = await Promise.allSettled([
    alice.auth.mutation(updateUserProfile, { username: ' Claimed ' }),
    bob.auth.mutation(completeOnboarding, { username: 'CLAIMED' }),
  ]);
  expect(claims.map(claim => claim.status).sort()).toEqual([
    'fulfilled',
    'rejected',
  ]);
  expect(claims.find(claim => claim.status === 'rejected')).toMatchObject({
    reason: { data: expect.stringContaining('USERNAME_TAKEN') },
  });
  expect(
    await t.query(checkUsernameAvailability, { username: 'claimed' })
  ).toMatchObject({ available: false });
});
