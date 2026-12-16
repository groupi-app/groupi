// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest';
import type { Page } from '@playwright/test';
import { authenticateFixture } from '../e2e/helpers/fixture-auth';

const origin = 'https://groupi-preview.example';
const identity = { email: 'fixture@test.groupi.gg', userId: 'fixture-user' };

afterEach(() => vi.unstubAllEnvs());

function authBoundary({
  fastStatus = 200,
  redirect = '/events',
  landed = origin + '/events',
  userId = identity.userId,
} = {}) {
  vi.stubEnv('E2E_TESTING', 'true');
  vi.stubEnv('E2E_BASE_URL', origin);
  vi.stubEnv('E2E_FIXTURE_KEY', 'mock-fixture-credential-for-tests-only');
  const link = 'http://localhost:3000/api/auth/magic-link/verify?token=mock';
  const fallback = vi.fn(async () => link);
  const getFixtureId = vi.fn(async () => 'fixture-id');
  const get = vi.fn(async (url: string) =>
    new URL(url).pathname === '/api/auth/get-session'
      ? {
          ok: () => true,
          json: async () => ({
            user: { email: identity.email, id: userId },
            session: { id: 'fixture-session', userId },
          }),
        }
      : { status: () => 302, headers: () => ({ location: redirect }) }
  );
  const post = vi.fn(async () => ({
    status: () => fastStatus,
    ok: () => fastStatus === 200,
    json: async () => ({ magicLinkUrl: link }),
  }));
  const goto = vi.fn();
  const page = { request: { get, post }, goto, url: () => landed };
  return {
    post,
    get,
    goto,
    fallback,
    getFixtureId,
    login: (base = origin) =>
      authenticateFixture(
        page as unknown as Page,
        base,
        identity,
        {
          createMagicLinkToken: fallback,
          getFixtureId,
        },
        '/events'
      ),
  };
}

test('fallback verifies against the trusted preview with the intended callback', async () => {
  const auth = authBoundary({ fastStatus: 404 });
  await auth.login();
  expect(auth.fallback).toHaveBeenCalledWith(identity.email);
  const verification = new URL(auth.get.mock.calls[0][0]);
  expect(verification.origin).toBe(origin);
  expect(verification.searchParams.get('callbackURL')).toBe(origin + '/events');
  expect(auth.goto).toHaveBeenCalledWith(origin + '/events', expect.anything());
});

test('fast login verifies the link once and checks the session', async () => {
  const auth = authBoundary();
  await auth.login();
  expect(auth.fallback).not.toHaveBeenCalled();
  expect(auth.post).toHaveBeenCalledWith(
    origin + '/api/auth/e2e-login',
    expect.objectContaining({
      data: { email: identity.email, fixtureId: 'fixture-id' },
    })
  );
  expect(auth.get).toHaveBeenCalledTimes(2);
  expect(auth.get).toHaveBeenLastCalledWith(origin + '/api/auth/get-session', {
    maxRedirects: 0,
    timeout: 10000,
  });
});

test.each([200, 404])(
  'rejects a different account on either path (%s)',
  async fastStatus => {
    const auth = authBoundary({ fastStatus, userId: 'different-user' });
    await expect(auth.login()).rejects.toThrow(
      'checking the fixture session identity'
    );
  }
);

test.each([200, 404])(
  'rejects a sign-in verification redirect on either path (%s)',
  async fastStatus => {
    const auth = authBoundary({ fastStatus, redirect: '/sign-in' });
    await expect(auth.login()).rejects.toThrow(
      'checking the verification destination'
    );
    expect(auth.goto).not.toHaveBeenCalled();
  }
);

test('rejects cross-origin verification redirects before navigating', async () => {
  const auth = authBoundary({ redirect: 'https://other.example/events' });
  await expect(auth.login()).rejects.toThrow(
    'checking the verification destination'
  );
  expect(auth.goto).not.toHaveBeenCalled();
});

test('rejects a different landing page even on the trusted origin', async () => {
  const auth = authBoundary({ landed: origin + '/onboarding' });
  await expect(auth.login()).rejects.toThrow(
    'loading the intended destination'
  );
});

test('rejects an untrusted runner origin without transmitting the key', async () => {
  const auth = authBoundary();
  await expect(auth.login('https://other.example')).rejects.toThrow(
    'configured preview origin'
  );
  expect(auth.post).not.toHaveBeenCalled();
});

test('requires isolated mode and a fixture key before making requests', async () => {
  const auth = authBoundary();
  vi.stubEnv('E2E_TESTING', undefined);
  await expect(auth.login()).rejects.toThrow('isolated E2E_TESTING mode');
  vi.stubEnv('E2E_TESTING', 'true');
  vi.stubEnv('E2E_FIXTURE_KEY', undefined);
  await expect(auth.login()).rejects.toThrow('valid E2E_FIXTURE_KEY');
  expect(auth.post).not.toHaveBeenCalled();
});

test('a refused fixture key does not trigger fallback', async () => {
  const auth = authBoundary({ fastStatus: 403 });
  await expect(auth.login()).rejects.toThrow('requesting a fixture login');
  expect(auth.fallback).not.toHaveBeenCalled();
});

test('verification failures keep credential-bearing URLs out of diagnostics', async () => {
  const auth = authBoundary();
  auth.get.mockRejectedValueOnce(
    new Error(
      'GET https://groupi-preview.example/api/auth/magic-link/verify?token=mock-secret'
    )
  );
  await expect(auth.login()).rejects.toEqual(
    new Error('Authenticated E2E setup failed while verifying the fixture link')
  );
});
