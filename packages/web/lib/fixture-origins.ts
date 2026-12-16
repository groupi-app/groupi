export const fixtureLoginFailureHeader = 'x-groupi-fixture-login-failure';

export const fixtureLoginFailures = [
  'backend-fixture-login-transport',
  'backend-fixture-login-http',
  'backend-fixture-login-mutation',
  'backend-fixture-login-response',
] as const;

export type FixtureLoginFailure = (typeof fixtureLoginFailures)[number];

function localOrigin(value: string | undefined, port: string) {
  const url = new URL(value ?? '');
  if (
    url.protocol !== 'http:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.port !== port ||
    (value !== url.origin && value !== url.origin + '/')
  ) {
    throw new Error('Expected an explicit loopback origin');
  }
  return url.origin;
}

export function fixtureOrigins(baseURL: string | undefined) {
  let origin: string;
  try {
    origin = localOrigin(process.env.E2E_BASE_URL, '3000');
    if (localOrigin(baseURL, '3000') !== origin) throw new Error();
  } catch {
    throw new Error(
      'Authenticated fixtures require the configured loopback web origin'
    );
  }

  try {
    const api = localOrigin(process.env.NEXT_PUBLIC_CONVEX_URL, '3210');
    const actions = localOrigin(
      process.env.NEXT_PUBLIC_CONVEX_SITE_URL,
      '3211'
    );
    if (
      localOrigin(process.env.NEXT_PUBLIC_BASE_URL, '3000') !== origin ||
      (process.env.CONVEX_URL !== undefined &&
        localOrigin(process.env.CONVEX_URL, '3210') !== api)
    ) {
      throw new Error();
    }
    return { origin, api, actions };
  } catch {
    throw new Error(
      'Authenticated fixtures require matching web and local Convex API and HTTP-actions origins'
    );
  }
}
