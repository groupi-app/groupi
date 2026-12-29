import { afterAll, expect, test, vi } from 'vitest';
const delivery = vi.hoisted(() => {
  vi.stubEnv('RESEND_API_KEY', 'isolated-test-key');
  vi.stubEnv('SITE_URL', 'https://ui.example');
  return { send: vi.fn().mockResolvedValue({ error: null }) };
});
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: delivery.send };
  },
}));
import { api, components } from '../_generated/api';
import { createAuth } from '../auth';
import { createTestInstance } from './test_helpers';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
afterAll(() => vi.unstubAllEnvs());

test('the hosted auth HTTP boundary sends a real one-use link and creates a minimal new account', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'hosted-brand-owner');
  const appId = await owner.auth.mutation(
    api.delegatedApps.mutations.registerApp,
    {
      name: 'Reading Circle',
      purpose: 'Hosted community sign-in',
      clientType: 'native',
      redirectUris: ['https://reading.example/callback'],
    }
  );
  await t.run(async ctx => {
    await ctx.db.patch(appId, {
      status: 'approved',
      appearance: {
        brandName: 'Reading Circle',
        senderName: 'Reading Circle',
        accent: '#991b1b',
      },
    });
    await ctx.db.insert('delegatedConsentRequests', {
      interactionId: 'trusted',
      appId,
      instanceId: 'https://issuer.example/oauth',
      requestedScopes: ['openid'],
      expiresAt: Date.now() + 60000,
    });
  });
  const request = async (input: Request) =>
    t.run(async ctx => {
      const response = await createAuth(ctx).handler(input);
      return {
        status: response.status,
        location: response.headers.get('location'),
        cookie: response.headers.get('set-cookie'),
        body: await response.text(),
      };
    });
  const response = await request(
    new Request('https://ui.example/api/auth/sign-in/magic-link', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://ui.example',
      },
      body: JSON.stringify({
        email: 'new-visitor@example.test',
        errorCallbackURL:
          '/sign-in?redirect=%252Foauth%252Fconsent%253FinteractionId%253Dtrusted',
        callbackURL:
          '/onboarding?redirect=%252Foauth%252Fconsent%253FinteractionId%253Dtrusted',
      }),
    })
  );
  expect(response.status).toBe(200);
  expect(delivery.send).toHaveBeenCalledOnce();
  const message = delivery.send.mock.calls[0][0];
  expect(message.subject).toBe('Sign in to Reading Circle');
  expect(message.from).toBe('Reading Circle <noreply@groupi.gg>');
  const link = message.html
    .match(/href="([^"]+)"/)?.[1]
    .replaceAll('&amp;', '&');
  expect(link).toBeTruthy();
  const rawToken = new URL(link!).searchParams.get('token');
  expect(rawToken).toBeTruthy();
  const records = await t.query(components.betterAuth.adapter.findMany, {
    model: 'verification',
    where: [],
    paginationOpts: { cursor: null, numItems: 10 },
  });
  const stored = records.page.find(
    record => JSON.parse(record.value).email === 'new-visitor@example.test'
  );
  expect(Boolean(stored && stored.identifier !== rawToken)).toBe(true);

  const verified = await request(new Request(link));
  expect(verified.status).toBe(302);
  expect(verified.location).toContain('/onboarding?redirect=');
  expect(verified.cookie).toContain('session_token');
  const reused = await request(new Request(link));
  expect(reused.location).toContain('error=INVALID_TOKEN');
  const recovery = new URL(reused.location!);
  expect(recovery.origin + recovery.pathname).toBe(
    'https://ui.example/sign-in'
  );
  expect(recovery.searchParams.get('redirect')).toBe(
    '/oauth/consent?interactionId=trusted'
  );
});

test('an expired email link returns to recovery without creating a session', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const email = 'expired-link@example.test';
  const signIn = await t.fetch('/api/auth/sign-in/magic-link', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://ui.example',
    },
    body: JSON.stringify({ email, errorCallbackURL: '/sign-in' }),
  });
  expect(signIn.status).toBe(200);
  const link = new URL(
    delivery.send.mock.calls
      .at(-1)![0]
      .html.match(/href="([^"]+)"/)[1]
      .replaceAll('&amp;', '&')
  );
  const records = await t.query(components.betterAuth.adapter.findMany, {
    model: 'verification',
    where: [],
    paginationOpts: { cursor: null, numItems: 10 },
  });
  const stored = records.page.find(
    record => JSON.parse(record.value).email === email
  );
  if (!stored) throw new Error('Expected a stored email verification');
  await t.mutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'verification',
      where: [{ field: '_id', operator: 'eq', value: stored._id }],
      update: { expiresAt: Date.now() - 1000 },
    },
  });

  const expired = await t.fetch(link.pathname + link.search);
  expect(expired.status).toBe(302);
  const recovery = new URL(expired.headers.get('location')!);
  expect(recovery.pathname).toBe('/sign-in');
  expect(recovery.searchParams.get('error')).toBeTruthy();
  expect(expired.headers.get('set-cookie')).toBeNull();
});

test.each([
  ['google', 'gmail.com', true, undefined, true, 'automatic'],
  ['google', 'example.com', true, 'EXAMPLE.COM', true, 'automatic'],
  ['google', 'example.com', true, undefined, true, 'explicit'],
  ['google', 'example.com', true, 'other.com', true, 'blocked'],
  ['google', 'gmail.com', false, undefined, true, 'blocked'],
  ['google', 'notgmail.com', true, undefined, true, 'blocked'],
  ['discord', 'example.com', true, undefined, true, 'automatic'],
  ['discord', 'example.com', false, undefined, true, 'blocked'],
  ['discord', 'example.com', true, undefined, false, 'blocked'],
] as const)(
  '%s @%s verified=%s hd=%s localVerified=%s linking=%s',
  async (provider, domain, verified, hd, localVerified, linking) => {
    vi.stubEnv('GOOGLE_CLIENT_ID', 'isolated-client');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'isolated-secret');
    vi.stubEnv('DISCORD_CLIENT_ID', 'isolated-client');
    vi.stubEnv('DISCORD_CLIENT_SECRET', 'isolated-secret');
    const t = createTestInstance();
    registerBetterAuth(t);
    const { user } = await createAuthAccount(t, 'existing-visitor');
    const email = 'existing-visitor@' + domain;
    await t.mutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: 'user',
        where: [{ field: '_id', operator: 'eq', value: user._id }],
        update: { email, emailVerified: localVerified },
      },
    });
    const request = async (input: Request) =>
      t.run(async ctx => {
        const response = await createAuth(ctx).handler(input);
        return {
          status: response.status,
          location: response.headers.get('location'),
          cookie: response.headers
            .getSetCookie()
            .map(value => value.split(';')[0])
            .join('; '),
          body: await response.text(),
        };
      });
    // Mock the provider responses, leaving Better Auth's profile mapping intact.
    const subject = '123456789012345678';
    const payload = btoa(
      JSON.stringify({
        sub: subject,
        name: 'Visitor',
        email,
        email_verified: verified,
        hd,
      })
    )
      .replaceAll('=', '')
      .replaceAll('+', '-')
      .replaceAll('/', '_');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const endpoint = url instanceof Request ? url.url : String(url);
        if (endpoint.includes('/api/users/')) {
          return Response.json({
            id: subject,
            username: 'visitor',
            avatar: null,
            discriminator: '0',
            email,
            verified,
          });
        }
        return Response.json({
          access_token: 'isolated-access',
          token_type: 'Bearer',
          expires_in: 3600,
          id_token: 'e30.' + payload + '.test',
        });
      })
    );
    try {
      const start = await request(
        new Request('https://ui.example/api/auth/sign-in/social', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'https://ui.example',
          },
          body: JSON.stringify({
            provider,
            callbackURL: '/oauth/consent?interactionId=trusted',
          }),
        })
      );
      const url = new URL(JSON.parse(start.body).url);
      const callback = new URL(
        'https://ui.example/api/auth/callback/' + provider
      );
      callback.searchParams.set('code', 'isolated-code');
      callback.searchParams.set('state', url.searchParams.get('state')!);
      const result = await request(
        new Request(callback, { headers: { cookie: start.cookie ?? '' } })
      );
      if (linking === 'automatic') {
        expect(result.location).toBe('/oauth/consent?interactionId=trusted');
        const session = await request(
          new Request('https://ui.example/api/auth/get-session', {
            headers: { cookie: result.cookie ?? '' },
          })
        );
        expect(JSON.parse(session.body).user.id).toBe(user._id);
      } else {
        expect(result.location).toContain('error=account_not_linked');
        const accounts = await t.query(components.betterAuth.adapter.findMany, {
          model: 'account',
          where: [{ field: 'userId', value: user._id }],
          paginationOpts: { cursor: null, numItems: 10 },
        });
        expect(accounts.page).toHaveLength(0);
        if (linking === 'blocked') return;
      }
      let cookie = result.cookie;
      if (linking === 'explicit') {
        // Linking is a separate action from a verified existing session.
        await request(
          new Request('https://ui.example/api/auth/sign-in/magic-link', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              origin: 'https://ui.example',
            },
            body: JSON.stringify({
              email,
              callbackURL: '/settings/account',
            }),
          })
        );
        const loginLink = delivery.send.mock.calls
          .at(-1)![0]
          .html.match(/href="([^"]+)"/)[1]
          .replaceAll('&amp;', '&');
        const signedIn = await request(new Request(loginLink));
        const explicit = await request(
          new Request('https://ui.example/api/auth/link-social', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              origin: 'https://ui.example',
              cookie: signedIn.cookie ?? '',
            },
            body: JSON.stringify({
              provider,
              callbackURL: '/settings/account',
            }),
          })
        );
        expect(explicit.status).toBe(200);
        const explicitUrl = new URL(JSON.parse(explicit.body).url);
        callback.searchParams.set(
          'state',
          explicitUrl.searchParams.get('state')!
        );
        const linked = await request(
          new Request(callback, {
            headers: { cookie: `${signedIn.cookie}; ${explicit.cookie}` },
          })
        );
        expect(linked.location).toBe('/settings/account');
        cookie = signedIn.cookie;
      }
      const accounts = await request(
        new Request('https://ui.example/api/auth/list-accounts', {
          headers: { cookie: cookie ?? '' },
        })
      );
      expect(JSON.parse(accounts.body)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            providerId: provider,
            accountId: subject,
          }),
        ])
      );
    } finally {
      vi.unstubAllGlobals();
    }
  }
);

test('an expired email link cannot create a session and returns to the exact hosted recovery', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const request = async (input: Request) =>
    t.run(async ctx => {
      const response = await createAuth(ctx).handler(input);
      return {
        status: response.status,
        location: response.headers.get('location'),
        cookie: response.headers.get('set-cookie'),
      };
    });
  await request(
    new Request('https://ui.example/api/auth/sign-in/magic-link', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://ui.example',
      },
      body: JSON.stringify({
        email: 'expired-visitor@example.test',
        callbackURL: '/onboarding',
        errorCallbackURL:
          '/sign-in?redirect=%252Foauth%252Fconsent%253FinteractionId%253Dtrusted',
      }),
    })
  );
  const link = delivery.send.mock.calls
    .at(-1)![0]
    .html.match(/href="([^"]+)"/)[1]
    .replaceAll('&amp;', '&');
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(Date.now() + 300001);
    const expired = await request(new Request(link));
    const recovery = new URL(expired.location!);
    expect(recovery.pathname).toBe('/sign-in');
    expect(recovery.searchParams.get('error')).toBe('INVALID_TOKEN');
    expect(recovery.searchParams.get('redirect')).toBe(
      '/oauth/consent?interactionId=trusted'
    );
    expect(expired.cookie).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test('unavailable email delivery does not acknowledge a successful sign-in email', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  delivery.send.mockResolvedValueOnce({
    error: { message: 'Isolated provider unavailable' },
  });
  const result = await t.run(async ctx => {
    const response = await createAuth(ctx).handler(
      new Request('https://ui.example/api/auth/sign-in/magic-link', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://ui.example',
        },
        body: JSON.stringify({
          email: 'unavailable-visitor@example.test',
          callbackURL: '/onboarding',
        }),
      })
    );
    return { status: response.status, body: await response.text() };
  });
  expect(result.status).toBe(500);
  expect(result.body).not.toContain('"status":true');
});

test('Discord enrollment requests consent only for targeted account linking and preserves the hosted Group return', async () => {
  vi.stubEnv('DISCORD_CLIENT_ID', 'discord-test-client');
  vi.stubEnv('DISCORD_CLIENT_SECRET', 'discord-test-secret');
  const t = createTestInstance();
  registerBetterAuth(t);
  const request = (path: string, body: unknown, cookie = '') =>
    t.run(async ctx => {
      const response = await createAuth(ctx).handler(
        new Request(`https://ui.example/api/auth/${path}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'https://ui.example',
            cookie,
          },
          body: JSON.stringify(body),
        })
      );
      return {
        status: response.status,
        cookie: response.headers.get('set-cookie'),
        body: await response.text(),
        location: response.headers.get('location'),
      };
    });
  const signedIn = await request('sign-up/email', {
    name: 'Discord consent',
    email: 'discord-consent@example.com',
    password: 'isolated-password-123456',
  });
  expect(signedIn.status).toBe(200);
  const linked = await request(
    'link-social',
    {
      provider: 'discord',
      scopes: ['identify', 'guilds', 'guilds.join'],
      callbackURL: '/groups/confirmed',
    },
    signedIn.cookie ?? ''
  );
  expect(linked.status).toBe(200);
  const url = new URL(JSON.parse(linked.body).url);
  expect(url.searchParams.get('prompt')).toBe('consent');
  expect(url.searchParams.get('scope')?.split(' ')).toContain('guilds.join');
  expect(url.searchParams.get('state')).toBeTruthy();
  expect(linked.location).toBe(url.toString());
  const ordinary = await request('sign-in/social', {
    provider: 'discord',
    callbackURL: '/groups/confirmed',
  });
  expect(ordinary.status).toBe(200);
  const ordinaryUrl = new URL(JSON.parse(ordinary.body).url);
  expect(ordinaryUrl.searchParams.get('prompt')).toBe('none');
  expect(ordinaryUrl.searchParams.get('scope')?.split(' ')).not.toContain(
    'guilds.join'
  );
  const state = ordinaryUrl.searchParams.get('state');
  if (!state)
    throw new Error('Discord sign-in did not issue verification state');
  const verification = await t.query(components.betterAuth.adapter.findOne, {
    model: 'verification',
    where: [{ field: 'identifier', value: state }],
  });
  expect(Boolean(verification)).toBe(true);
});

const usernamePassword = 'isolated-password-123456';

function usernameRoutes(t: ReturnType<typeof createTestInstance>) {
  registerBetterAuth(t);
  return (path: string, body: Record<string, unknown>, cookie = '') =>
    t.run(async ctx => {
      const response = await createAuth(ctx).handler(
        new Request(`https://ui.example/api/auth/${path}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'https://ui.example',
            cookie,
          },
          body: JSON.stringify(body),
        })
      );
      return {
        status: response.status,
        body: await response.json(),
        cookie: response.headers.get('set-cookie') ?? '',
      };
    });
}

const usernameSignup = {
  name: 'Username route test',
  password: usernamePassword,
};

test('Better Auth uses the canonical username for writes, availability and sign-in', async () => {
  const request = usernameRoutes(createTestInstance());
  const first = await request('sign-up/email', {
    ...usernameSignup,
    email: 'username-first@example.test',
    username: '  Mixed_User-7  ',
  });
  expect(first).toMatchObject({
    status: 200,
    body: { user: { username: 'mixed_user-7' } },
  });
  const duplicate = await request('sign-up/email', {
    ...usernameSignup,
    email: 'username-other@example.test',
    username: 'MIXED_USER-7',
  });
  expect(duplicate).toMatchObject({
    status: 400,
    body: { code: 'USERNAME_IS_ALREADY_TAKEN' },
  });

  const update = await request(
    'update-user',
    { username: `  ${'A'.repeat(50)}  ` },
    first.cookie
  );
  expect(update.status).toBe(200);
  const availability = await request('is-username-available', {
    username: `  ${'A'.repeat(50)}  `,
  });
  expect(availability).toMatchObject({
    status: 200,
    body: { available: false },
  });
  const signIn = await request('sign-in/username', {
    username: 'A'.repeat(50),
    password: usernamePassword,
  });
  expect(signIn).toMatchObject({
    status: 200,
    body: { user: { username: 'a'.repeat(50) } },
  });
});

test('Better Auth rejects invalid username writes and keeps legacy dotted sign-in', async () => {
  const t = createTestInstance();
  const request = usernameRoutes(t);
  const email = 'legacy-username@example.test';

  for (const input of [
    { username: 'legacy.name' },
    { username: 'Kelvin' },
    { displayUsername: 'legacy.name' },
  ]) {
    const invalid = await request('sign-up/email', {
      ...usernameSignup,
      email,
      ...input,
    });
    expect(invalid).toMatchObject({
      status: 400,
      body: { code: 'INVALID_USERNAME' },
    });
  }

  const created = await request('sign-up/email', {
    ...usernameSignup,
    email,
    username: 'legacy_name',
  });
  expect(created.status).toBe(200);
  const invalidUpdate = await request(
    'update-user',
    { username: 'legacy.name' },
    created.cookie
  );
  expect(invalidUpdate).toMatchObject({
    status: 400,
    body: { code: 'INVALID_USERNAME' },
  });

  // Seed the same stored username a legacy signup would have created.
  await t.mutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'user',
      where: [{ field: 'email', value: email }],
      update: { username: 'legacy.name' },
    },
  });
  const legacy = await request('sign-in/username', {
    username: 'Legacy.Name',
    password: usernamePassword,
  });
  expect(legacy).toMatchObject({
    status: 200,
    body: { user: { username: 'legacy.name' } },
  });
});
