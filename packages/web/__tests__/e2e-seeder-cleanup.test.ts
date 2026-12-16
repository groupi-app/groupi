import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ mutation: vi.fn() }));
vi.mock('convex/browser', () => ({
  ConvexHttpClient: class {
    mutation = mocks.mutation;
  },
}));
import { ConvexSeeder } from '../e2e/helpers/convex-seeder';
beforeEach(() => {
  mocks.mutation.mockReset();
  vi.stubEnv('E2E_TESTING', 'true');
  vi.stubEnv('E2E_BASE_URL', 'http://127.0.0.1:3000');
  vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'http://127.0.0.1:3000');
  vi.stubEnv('NEXT_PUBLIC_CONVEX_URL', 'http://127.0.0.1:3210');
  vi.stubEnv('NEXT_PUBLIC_CONVEX_SITE_URL', 'http://127.0.0.1:3211');
  vi.stubEnv('CONVEX_URL', 'http://127.0.0.1:3210');
  vi.stubEnv('E2E_FIXTURE_KEY', 'test-only-fixture-key-at-least-32-characters');
});
afterEach(() => vi.unstubAllEnvs());

function reference(name: string) {
  return expect.objectContaining({
    [Symbol.for('functionName')]: `e2e/mutations:${name}`,
  });
}

it('retains the attempt after an unconfirmed cleanup and retries for its receipt', async () => {
  mocks.mutation
    .mockResolvedValueOnce('fixture-id')
    .mockRejectedValueOnce(new Error('response lost'))
    .mockResolvedValueOnce(undefined);
  const seeder = new ConvexSeeder();
  expect(
    await seeder.createMagicLinkToken('fixture@example.invalid')
  ).toBeNull();
  await expect(seeder.cleanup()).rejects.toThrow(
    'Failed to confirm E2E fixture cleanup'
  );
  const { runId, attemptId } = mocks.mutation.mock.calls[0][1];
  const receipt = { success: true, runId, attemptId, retiredAt: 123 };
  mocks.mutation.mockResolvedValueOnce(receipt);
  expect(await seeder.cleanup()).toEqual(receipt);
  expect(mocks.mutation).toHaveBeenLastCalledWith(
    reference('cleanupFixtureAttempt'),
    expect.objectContaining({ fixtureId: 'fixture-id' })
  );
});

it('can retire an attempt when the runner loses the initial ownership response', async () => {
  mocks.mutation
    .mockRejectedValueOnce(new Error('response lost'))
    .mockResolvedValueOnce('fixture-id');
  const seeder = new ConvexSeeder();
  await expect(seeder.getFixtureId()).rejects.toThrow('response lost');
  expect(await seeder.getFixtureId()).toBe('fixture-id');
  expect(mocks.mutation.mock.calls[1]).toEqual(mocks.mutation.mock.calls[0]);
});

it('refuses an inherited remote Convex URL before starting an attempt', () => {
  vi.stubEnv('CONVEX_URL', 'https://fixture.convex.cloud');
  expect(() => new ConvexSeeder()).toThrow(
    'local Convex API and HTTP-actions origins'
  );
  expect(mocks.mutation).not.toHaveBeenCalled();
});
