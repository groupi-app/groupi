import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  cleanup: vi.fn(),
  createMagicLinkToken: vi.fn(),
  fixtures: {} as Record<
    string,
    (
      dependencies: Record<string, unknown>,
      use: (value: unknown) => Promise<void>,
      testInfo?: { attach: () => Promise<void> }
    ) => Promise<void>
  >,
}));

vi.mock('@playwright/test', () => ({
  test: {
    extend: (fixtures: typeof mocks.fixtures) => {
      mocks.fixtures = fixtures;
      return {};
    },
  },
  expect: {},
}));

vi.mock('../e2e/helpers/convex-seeder', () => ({
  ConvexSeeder: class {
    cleanup = mocks.cleanup;
    createMagicLinkToken = mocks.createMagicLinkToken;
    getFixtureId = async () => 'fixture-attempt';
  },
}));

import '../e2e/fixtures/base.fixture';

const origin = 'http://localhost:3000';
const identity = { email: 'fixture@example.invalid', userId: 'fixture-user' };
const magicLinkUrl =
  'http://localhost:3000/api/auth/magic-link/verify?token=fixture-token';

function browserBoundary({
  fastStatus = 200,
  destination = origin + '/events',
  sessionAvailable = true,
  target = '/events',
} = {}) {
  const ready = vi.fn();
  const page = {
    getByRole: vi.fn(() => ({ waitFor: ready })),
    request: {
      post: vi.fn(async () => ({
        ok: () => fastStatus === 200,
        status: () => fastStatus,
        json: async () => ({ magicLinkUrl }),
      })),
      get: vi.fn(async (url: string) =>
        new URL(url).pathname === '/api/auth/get-session'
          ? {
              ok: () => true,
              json: async () =>
                sessionAvailable
                  ? {
                      session: { id: 'session', userId: identity.userId },
                      user: { id: identity.userId, email: identity.email },
                    }
                  : null,
            }
          : { status: () => 302, headers: () => ({ location: target }) }
      ),
    },
    url: () => destination,
    goto: vi.fn(async () => ({ ok: () => true })),
    close: vi.fn(),
  };
  const context = {
    newPage: vi.fn().mockResolvedValue(page),
    close: vi.fn(),
  };
  const run = (
    name: 'authenticatedContext' | 'unonboardedPage',
    use: (value: unknown) => Promise<void>
  ) =>
    mocks.fixtures.seeder(
      {},
      seeder =>
        mocks.fixtures[name](
          {
            browser: { newContext: vi.fn().mockResolvedValue(context) },
            baseURL: origin,
            authenticatedUser: identity,
            unonboardedUser: identity,
            seeder,
          },
          use
        ),
      { attach: vi.fn() }
    );
  return { context, page, run, ready };
}

describe('authenticated fixture prerequisites', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('E2E_TESTING', 'true');
    vi.stubEnv('E2E_BASE_URL', origin);
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', origin);
    vi.stubEnv('NEXT_PUBLIC_CONVEX_URL', 'http://localhost:3210');
    vi.stubEnv('NEXT_PUBLIC_CONVEX_SITE_URL', 'http://localhost:3211');
    vi.stubEnv('CONVEX_URL', undefined);
    vi.stubEnv('E2E_FIXTURE_KEY', 'mock-fixture-credential-for-tests-only');
    mocks.cleanup.mockResolvedValue(undefined);
    mocks.createMagicLinkToken.mockResolvedValue(magicLinkUrl);
  });

  afterEach(() => vi.unstubAllEnvs());

  it.each(['authenticatedContext', 'unonboardedPage'] as const)(
    '%s releases resources when authentication is refused',
    async name => {
      const { context, run } = browserBoundary({ fastStatus: 403 });
      const use = vi.fn();

      await expect(run(name, use)).rejects.toThrow(
        'requesting a fixture login'
      );

      expect(use).not.toHaveBeenCalled();
      expect(mocks.createMagicLinkToken).not.toHaveBeenCalled();
      expect(mocks.cleanup).toHaveBeenCalledOnce();
      expect(context.close).toHaveBeenCalledOnce();
    }
  );

  it('uses the verified onboarding page without a second auth bootstrap', async () => {
    const { context, page, run } = browserBoundary({
      destination: origin + '/onboarding',
      target: '/onboarding',
    });
    const use = vi.fn(async (landing: unknown) => {
      expect(landing).toBe(page);
      expect(page.close).not.toHaveBeenCalled();
      expect(context.close).not.toHaveBeenCalled();
    });

    await run('unonboardedPage', use);

    expect(page.goto).toHaveBeenCalledWith(
      origin + '/onboarding',
      expect.anything()
    );
    expect(context.newPage).toHaveBeenCalledOnce();
    expect(page.goto).toHaveBeenCalledOnce();
    expect(use).toHaveBeenCalledExactlyOnceWith(page);
    expect(context.close).toHaveBeenCalledOnce();
  });

  it('closes the context even when test execution and cleanup fail', async () => {
    const { context, run } = browserBoundary();
    const use = vi.fn().mockRejectedValue(new Error('test failed'));
    mocks.cleanup.mockRejectedValueOnce(new Error('cleanup failed'));

    await expect(run('authenticatedContext', use)).rejects.toThrow(
      'cleanup failed'
    );

    expect(use).toHaveBeenCalledExactlyOnceWith(context);
    expect(mocks.cleanup).toHaveBeenCalledOnce();
    expect(context.close).toHaveBeenCalledOnce();
  });

  describe.each([
    { path: 'fast login', fastStatus: 200 },
    { path: 'fallback', fastStatus: 404 },
  ])('$path', ({ fastStatus }) => {
    it.each([
      [
        origin + '/sign-in?callbackURL=/events',
        true,
        'loading the intended destination',
      ],
      [
        origin + '/api/auth/magic-link/verify?callbackURL=/events',
        true,
        'loading the intended destination',
      ],
      [
        'https://wrong-origin.example/events',
        true,
        'loading the intended destination',
      ],
      [origin + '/events-old', true, 'loading the intended destination'],
      [origin + '/events', false, 'checking the fixture session identity'],
    ] as const)(
      'rejects landing at %s with session available=%s',
      async (destination, sessionAvailable, error) => {
        const { context, run } = browserBoundary({
          fastStatus,
          destination,
          sessionAvailable,
        });
        const use = vi.fn();

        await expect(run('authenticatedContext', use)).rejects.toThrow(error);

        expect(use).not.toHaveBeenCalled();
        expect(context.close).toHaveBeenCalledOnce();
        expect(mocks.cleanup).toHaveBeenCalledOnce();
      }
    );

    it('keeps the landing page open until client authentication finishes', async () => {
      const { context, page, run, ready } = browserBoundary({ fastStatus });
      const use = vi.fn();
      ready.mockImplementationOnce(async () => {
        expect(page.close).not.toHaveBeenCalled();
        throw new Error('browser guard pending');
      });
      await expect(run('authenticatedContext', use)).rejects.toThrow(
        'browser guard pending'
      );
      expect(use).not.toHaveBeenCalled();
      expect(context.close).toHaveBeenCalledOnce();
    });

    it('hands the context to the test after reaching events with the fixture session', async () => {
      const { context, page, run } = browserBoundary({ fastStatus });
      const use = vi.fn();

      await run('authenticatedContext', use);

      expect(page.request.post).toHaveBeenCalledWith(
        origin + '/api/auth/e2e-login',
        expect.objectContaining({
          data: { email: identity.email, fixtureId: 'fixture-attempt' },
          maxRedirects: 0,
        })
      );
      expect(page.request.get).toHaveBeenLastCalledWith(
        origin + '/api/auth/get-session',
        { maxRedirects: 0, timeout: 10000 }
      );
      expect(use).toHaveBeenCalledExactlyOnceWith(context);
      expect(context.close).toHaveBeenCalledOnce();
      expect(mocks.cleanup).toHaveBeenCalledOnce();
    });
  });
});
