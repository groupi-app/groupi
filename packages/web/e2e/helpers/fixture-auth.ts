import type { Page } from '@playwright/test';

const verificationPath = '/api/auth/magic-link/verify';

export function fixtureAuthConfig(baseURL: string | undefined) {
  if (process.env.E2E_TESTING !== 'true') {
    throw new Error('Authenticated fixtures require isolated E2E_TESTING mode');
  }
  const key = process.env.E2E_FIXTURE_KEY;
  if (!key || key.length < 32) {
    throw new Error('Authenticated fixtures require a valid E2E_FIXTURE_KEY');
  }
  try {
    const preview = new URL(process.env.E2E_BASE_URL ?? '');
    const base = new URL(baseURL ?? '');
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(
      preview.hostname
    );
    if (
      (preview.protocol !== 'https:' &&
        !(local && preview.protocol === 'http:')) ||
      preview.username ||
      preview.password ||
      preview.search ||
      preview.hash ||
      preview.pathname !== '/' ||
      base.origin !== preview.origin ||
      base.username ||
      base.password
    ) {
      throw new Error();
    }
    return { origin: preview.origin, key };
  } catch {
    throw new Error(
      'Authenticated fixtures require the configured preview origin'
    );
  }
}

export async function authenticateFixture(
  page: Page,
  baseURL: string | undefined,
  identity: { email: string; userId: string },
  seeder: {
    createMagicLinkToken: (email: string) => Promise<string | null>;
    trackMagicLinkToken: (token: string) => void;
  },
  destination: '/events' | '/onboarding'
): Promise<void> {
  const { origin, key } = fixtureAuthConfig(baseURL);
  const target = new URL(destination, origin);
  let stage = 'requesting a fixture login';
  try {
    const fast = await page.request.post(
      new URL('/api/auth/e2e-login', origin).href,
      {
        data: { email: identity.email },
        headers: { 'x-e2e-fixture-key': key },
        maxRedirects: 0,
        timeout: 10000,
      }
    );

    let link: string | null;
    if (fast.ok()) {
      link = (await fast.json()).magicLinkUrl;
    } else if (fast.status() === 404 || fast.status() >= 500) {
      stage = 'creating a fallback fixture link';
      link = await seeder.createMagicLinkToken(identity.email);
    } else {
      throw new Error();
    }

    stage = 'verifying the fixture link';
    const issued = new URL(link ?? '');
    const token = issued.searchParams.get('token');
    if (issued.pathname !== verificationPath || !token) throw new Error();
    if (fast.ok()) seeder.trackMagicLinkToken(token);

    // Convex can issue a URL rooted at SITE_URL. Only use its opaque token.
    const verify = new URL(verificationPath, origin);
    verify.searchParams.set('token', token);
    verify.searchParams.set('callbackURL', target.href);
    verify.searchParams.set('newUserCallbackURL', target.href);
    const result = await page.request.get(verify.href, {
      maxRedirects: 0,
      timeout: 10000,
    });
    stage = 'checking the verification destination';
    const location = result.headers().location;
    if (
      result.status() < 300 ||
      result.status() >= 400 ||
      !location ||
      new URL(location, origin).href !== target.href
    ) {
      throw new Error();
    }

    stage = 'loading the intended destination';
    await page.goto(target.href, {
      waitUntil: 'domcontentloaded',
      timeout: 10000,
    });
    if (page.url() !== target.href) throw new Error();

    stage = 'checking the fixture session identity';
    const response = await page.request.get(
      new URL('/api/auth/get-session', origin).href,
      {
        maxRedirects: 0,
        timeout: 10000,
      }
    );
    if (!response.ok()) throw new Error();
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
      stage = 'checking the final browser destination';
      throw new Error();
    }
  } catch {
    // Playwright and fetch errors can include credential headers or full verification URLs.
    throw new Error(`Authenticated E2E setup failed while ${stage}`);
  }
}
