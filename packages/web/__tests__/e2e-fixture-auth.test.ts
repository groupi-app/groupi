// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest';
import type { Page } from '@playwright/test';
import {
  authenticateFixture,
  FixtureAuthError,
} from '../e2e/helpers/fixture-auth';

const origin = 'http://127.0.0.1:3000';
const identity = { email: 'fixture@test.groupi.gg', userId: 'fixture-user' };

afterEach(() => vi.unstubAllEnvs());

function authBoundary({
  fastStatus = 200,
  fastFailure = '',
  redirect = '/events',
  verificationStatus = 302,
  landed = origin + '/events',
  userId = identity.userId,
  destinationOK = true,
} = {}) {
  vi.stubEnv('E2E_TESTING', 'true');
  vi.stubEnv('E2E_BASE_URL', origin);
  vi.stubEnv('E2E_FIXTURE_KEY', 'mock-fixture-credential-for-tests-only');
  vi.stubEnv('NEXT_PUBLIC_BASE_URL', origin);
  vi.stubEnv('NEXT_PUBLIC_CONVEX_URL', 'http://127.0.0.1:3210');
  vi.stubEnv('NEXT_PUBLIC_CONVEX_SITE_URL', 'http://127.0.0.1:3211');
  vi.stubEnv('CONVEX_URL', undefined);
  const link = 'http://127.0.0.1:3000/api/auth/magic-link/verify?token=mock';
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
      : {
          status: () => verificationStatus,
          headers: () => ({ location: redirect }),
        }
  );
  const post = vi.fn(async () => ({
    status: () => fastStatus,
    headers: () => ({ 'x-groupi-fixture-login-failure': fastFailure }),
    ok: () => fastStatus === 200,
    json: async () => ({ magicLinkUrl: link }),
  }));
  const goto = vi.fn(async () => ({
    ok: () => destinationOK,
    status: () => (destinationOK ? 200 : 500),
  }));
  const page = { request: { get, post }, goto, url: () => landed };
  return {
    post,
    get,
    goto,
    fallback,
    getFixtureId,
    login: (base = origin, path: 'auto' | 'primary' | 'fallback' = 'auto') =>
      authenticateFixture(
        page as unknown as Page,
        base,
        identity,
        {
          createMagicLinkToken: fallback,
          getFixtureId,
        },
        '/events',
        path
      ),
  };
}

test('fallback verifies against the trusted loopback origin with the intended callback', async () => {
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
    'configured loopback web origin'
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
      'GET http://127.0.0.1:3000/api/auth/magic-link/verify?token=mock-secret'
    )
  );
  await expect(auth.login()).rejects.toStrictEqual(
    new FixtureAuthError('verify')
  );
});

test('rejects a remote web origin even when the runner agrees with it', async () => {
  const auth = authBoundary();
  const remote = 'https://remote.example';
  vi.stubEnv('E2E_BASE_URL', remote);
  await expect(auth.login(remote)).rejects.toThrow(
    'configured loopback web origin'
  );
  expect(auth.post).not.toHaveBeenCalled();
});

test.each([
  'NEXT_PUBLIC_CONVEX_URL',
  'NEXT_PUBLIC_CONVEX_SITE_URL',
  'CONVEX_URL',
  'NEXT_PUBLIC_BASE_URL',
])('rejects inherited remote %s before sending credentials', async name => {
  const auth = authBoundary();
  vi.stubEnv(name, 'https://remote.example');
  await expect(auth.login()).rejects.toThrow(
    'local Convex API and HTTP-actions origins'
  );
  expect(auth.post).not.toHaveBeenCalled();
});

test('a broken primary endpoint fails setup without trying fallback', async () => {
  const auth = authBoundary({ fastStatus: 500 });
  await expect(auth.login()).rejects.toThrow('requesting a fixture login');
  expect(auth.fallback).not.toHaveBeenCalled();
});

test('explicit primary mode fails when the primary endpoint is absent', async () => {
  const auth = authBoundary({ fastStatus: 404 });
  await expect(auth.login(origin, 'primary')).rejects.toThrow(
    'requesting a fixture login'
  );
  expect(auth.fallback).not.toHaveBeenCalled();
});

test('explicit fallback mode verifies successfully without the primary endpoint', async () => {
  const auth = authBoundary();
  await auth.login(origin, 'fallback');
  expect(auth.post).not.toHaveBeenCalled();
  expect(auth.fallback).toHaveBeenCalledWith(identity.email);
});

test('rejects an HTTP error at the intended destination', async () => {
  const auth = authBoundary({ destinationOK: false });
  await expect(auth.login()).rejects.toThrow(
    'loading the intended destination'
  );
});

test('reports the stage and status of a rate-limited verification without retrying it', async () => {
  const auth = authBoundary({ verificationStatus: 429 });

  await expect(auth.login()).rejects.toMatchObject({
    stage: 'callback',
    status: 429,
  });
  expect(auth.get).toHaveBeenCalledTimes(1);
  expect(auth.goto).not.toHaveBeenCalled();
});

test.each([
  ['backend-fixture-login-mutation', 'backend-fixture-login-mutation'],
  ['mock-sensitive-header', undefined],
] as const)(
  'allows only known fixture login failure categories',
  async (fastFailure, failure) => {
    const auth = authBoundary({ fastStatus: 500, fastFailure });

    await expect(auth.login()).rejects.toStrictEqual(
      new FixtureAuthError('issue', 500, failure)
    );
    expect(auth.fallback).not.toHaveBeenCalled();
    expect(auth.get).not.toHaveBeenCalled();
  }
);
