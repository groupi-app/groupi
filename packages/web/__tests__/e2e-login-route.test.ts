// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '../app/api/auth/e2e-login/route';

vi.unmock('@/convex/_generated/api');

const { mutation, clientOptions } = vi.hoisted(() => ({
  mutation: vi.fn(),
  clientOptions: vi.fn(),
}));
vi.mock('convex/browser', () => ({
  ConvexHttpClient: class {
    constructor(_url: string, options: { fetch: typeof fetch }) {
      clientOptions(options);
    }
    mutation = mutation;
  },
}));

const origin = 'http://127.0.0.1:3000';
const key = 'mock-fixture-credential-for-tests-only';
const endpoint = '/api/auth/e2e-login';

function login(providedKey = key, requestOrigin = origin) {
  return POST(
    new NextRequest(requestOrigin + endpoint, {
      method: 'POST',
      headers: {
        'x-e2e-fixture-key': providedKey,
        host: new URL(requestOrigin).host,
      },
      body: JSON.stringify({
        email: 'fixture@example.invalid',
        fixtureId: 'attempt',
      }),
    })
  );
}

beforeEach(() => {
  vi.stubEnv('E2E_TESTING', 'true');
  vi.stubEnv('E2E_FIXTURE_KEY', key);
  vi.stubEnv('E2E_BASE_URL', origin);
  vi.stubEnv('NEXT_PUBLIC_BASE_URL', origin);
  vi.stubEnv('NEXT_PUBLIC_CONVEX_URL', 'http://127.0.0.1:3210');
  vi.stubEnv('NEXT_PUBLIC_CONVEX_SITE_URL', 'http://127.0.0.1:3211');
  vi.stubEnv('CONVEX_URL', undefined);
  mutation.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test('refuses a missing or incorrect fixture key before contacting Convex', async () => {
  expect((await login('')).status).toBe(403);
  expect((await login(key.slice(0, -1) + 'X')).status).toBe(403);
  expect(mutation).not.toHaveBeenCalled();
});

test('rejects an inherited remote actions origin before contacting Convex', async () => {
  vi.stubEnv('NEXT_PUBLIC_CONVEX_SITE_URL', 'https://remote.example');
  expect((await login()).ok).toBe(false);
  expect(mutation).not.toHaveBeenCalled();
});

test('rejects a different incoming web origin before contacting Convex', async () => {
  expect((await login(key, 'http://localhost:3000')).ok).toBe(false);
  expect(mutation).not.toHaveBeenCalled();
});

test('returns a non-cacheable verification link without a session cookie', async () => {
  const url = origin + '/api/auth/magic-link/verify?token=mock';
  mutation.mockResolvedValue({ url, token: 'mock' });
  const result = await login();
  expect(result.status).toBe(200);
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(result.headers.has('set-cookie')).toBe(false);
  expect(await result.json()).toEqual({ magicLinkUrl: url });
});

test.each([
  [undefined, 'backend-fixture-login-transport'],
  [503, 'backend-fixture-login-http'],
  [560, 'backend-fixture-login-mutation'],
])(
  'reports safe Convex failure for upstream status %s',
  async (status, expected) => {
    const sensitive = 'mock-upstream-error-with-credential';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        if (status === undefined) throw new Error(sensitive);
        return new Response(sensitive, { status });
      })
    );
    mutation.mockImplementation(async () => {
      const options = clientOptions.mock.lastCall?.[0];
      await options?.fetch('http://127.0.0.1:3210/api/mutation');
      throw new Error(sensitive);
    });

    const response = await login();
    expect(response.status).toBe(500);
    expect(response.headers.get('x-groupi-fixture-login-failure')).toBe(
      expected
    );
    expect(await response.text()).not.toContain(sensitive);
  }
);
