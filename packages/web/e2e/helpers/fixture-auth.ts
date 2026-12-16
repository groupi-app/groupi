import type { Page } from '@playwright/test';
import {
  fixtureLoginFailureHeader,
  fixtureLoginFailures,
  fixtureOrigins,
  type FixtureLoginFailure,
} from '../../lib/fixture-origins';

const verificationPath = '/api/auth/magic-link/verify';

const authStages = {
  issue: 'requesting a fixture login',
  fallback: 'creating a fallback fixture link',
  verify: 'verifying the fixture link',
  callback: 'checking the verification destination',
  landing: 'loading the intended destination',
  session: 'checking the fixture session identity',
  'final-location': 'checking the final browser destination',
} as const;

export class FixtureAuthError extends Error {
  constructor(
    readonly stage: keyof typeof authStages,
    readonly status?: number,
    readonly failure?: FixtureLoginFailure
  ) {
    super(`Authenticated E2E setup failed while ${authStages[stage]}`);
  }
}

export function fixtureAuthConfig(baseURL: string | undefined) {
  if (process.env.E2E_TESTING !== 'true') {
    throw new Error('Authenticated fixtures require isolated E2E_TESTING mode');
  }
  const key = process.env.E2E_FIXTURE_KEY;
  if (!key || key.length < 32) {
    throw new Error('Authenticated fixtures require a valid E2E_FIXTURE_KEY');
  }
  return { ...fixtureOrigins(baseURL), key };
}

export async function authenticateFixture(
  page: Page,
  baseURL: string | undefined,
  identity: { email: string; userId: string },
  seeder: {
    createMagicLinkToken: (email: string) => Promise<string | null>;
    getFixtureId: () => Promise<string>;
  },
  destination: '/events' | '/onboarding' | `/event/${string}/settings/details`,
  path: 'auto' | 'primary' | 'fallback' = 'auto'
): Promise<void> {
  const { origin, key } = fixtureAuthConfig(baseURL);
  const target = new URL(destination, origin);
  let stage: keyof typeof authStages = 'issue';
  let status: number | undefined;
  let failure: FixtureLoginFailure | undefined;
  try {
    const fast =
      path === 'fallback'
        ? null
        : await page.request.post(new URL('/api/auth/e2e-login', origin).href, {
            data: {
              email: identity.email,
              fixtureId: await seeder.getFixtureId(),
            },
            headers: { 'x-e2e-fixture-key': key },
            maxRedirects: 0,
            timeout: 10000,
          });

    let link: string | null;
    if (fast?.ok()) {
      link = (await fast.json()).magicLinkUrl;
    } else if (
      path === 'fallback' ||
      (path === 'auto' && fast?.status() === 404)
    ) {
      stage = 'fallback';
      link = await seeder.createMagicLinkToken(identity.email);
    } else {
      status = fast?.status();
      const observed = fast?.headers()[fixtureLoginFailureHeader];
      failure = fixtureLoginFailures.find(category => category === observed);
      throw new Error();
    }

    stage = 'verify';
    const issued = new URL(link ?? '');
    const token = issued.searchParams.get('token');
    if (
      issued.origin !== origin ||
      issued.username ||
      issued.password ||
      issued.pathname !== verificationPath ||
      !token
    ) {
      throw new Error();
    }

    // Supply the callback explicitly for both Better Auth verification paths.
    const verify = new URL(verificationPath, origin);
    verify.searchParams.set('token', token);
    verify.searchParams.set('callbackURL', target.href);
    verify.searchParams.set('newUserCallbackURL', target.href);
    const result = await page.request.get(verify.href, {
      maxRedirects: 0,
      timeout: 10000,
    });
    stage = 'callback';
    const responseStatus = result.status();
    if (responseStatus < 300 || responseStatus >= 400) {
      status = responseStatus;
      throw new Error();
    }
    const location = result.headers().location;
    if (!location || new URL(location, origin).href !== target.href)
      throw new Error();

    stage = 'landing';
    const destinationResponse = await page.goto(target.href, {
      waitUntil: 'domcontentloaded',
      timeout: 10000,
    });
    if (!destinationResponse?.ok()) {
      status = destinationResponse?.status();
      throw new Error();
    }
    if (page.url() !== target.href) throw new Error();

    stage = 'session';
    const response = await page.request.get(
      new URL('/api/auth/get-session', origin).href,
      {
        maxRedirects: 0,
        timeout: 10000,
      }
    );
    if (!response.ok()) {
      status = response.status();
      throw new Error();
    }
    const resultSession = await response.json();
    if (
      !resultSession?.session?.id ||
      resultSession.session.userId !== identity.userId ||
      resultSession.user?.id !== identity.userId ||
      resultSession.user.email !== identity.email
    ) {
      throw new Error();
    }

    if (page.url() !== target.href) {
      stage = 'final-location';
      throw new Error();
    }
  } catch {
    // Playwright and fetch errors can include credential headers or full verification URLs.
    throw new FixtureAuthError(stage, status, failure);
  }
}
