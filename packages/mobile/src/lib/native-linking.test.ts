import { afterEach, describe, expect, it, vi } from 'vitest';

import { normalizeNativeIntentPath } from './native-linking';

describe('normalizeNativeIntentPath', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['https://www.groupi.gg/invite/invite-token', '/invite/invite-token'],
    [
      'https://www.groupi.gg/invite/invite-token?kind=group-guest',
      '/invite/invite-token?kind=group-guest',
    ],
    [
      'groupi://invite/invite-token?kind=group-guest',
      '/invite/invite-token?kind=group-guest',
    ],
    [
      'https://www.groupi.gg/invite/invite-token?kind=group-guest&redirect=https://evil.test',
      '/',
    ],
    ['groupi://invite/invite-token?kind=group-guest&kind=group-guest', '/'],
    ['https://evil.test/invite/invite-token?kind=group-guest', '/'],
    ['https://www.groupi.gg/invite/invite-token?kind=unknown', '/'],
    ['https://groupi.gg/event/event-123', '/event/event-123'],
    [
      'https://www.groupi.gg/event/event-123/post/post-456?source=email',
      '/event/event-123/post/post-456',
    ],
    ['https://groupi.gg/event/event-123/apply', '/event/event-123/application'],
    [
      'https://groupi.gg/event/event-123/settings/applications',
      '/event/event-123/applications',
    ],
    [
      'https://groupi.gg/g/group-123#group-applications',
      '/groups/group-123/apply',
    ],
    [
      'https://groupi.gg/groups/group-123#group-applications',
      '/groups/group-123/applications',
    ],
    [
      'https://groupi.gg/groups/group-123/polls/new',
      '/groups/group-123/polls/create',
    ],
    [
      'https://groupi.gg/groups/group-123/polls/poll-123/settings',
      '/groups/group-123/polls/poll-123/manage',
    ],
    [
      'https://groupi.gg/groups/group-123/forms/new',
      '/groups/group-123/forms/create',
    ],
    [
      'https://groupi.gg/groups/group-123/forms/tool-123/settings',
      '/groups/group-123/forms/tool-123/manage',
    ],
    [
      'groupi:///groups/group-123/forms/tool-123/history',
      '/groups/group-123/forms/tool-123/history',
    ],
    [
      'https://groupi.gg/groups/group-123/forms/tool-123/results',
      '/groups/group-123/forms/tool-123/results',
    ],
    ['groupi:///settings/privacy', '/settings/privacy'],
    ['groupi://invite/invite-token', '/invite/invite-token'],
  ])('routes supported Groupi link %s', (path, expected) => {
    expect(normalizeNativeIntentPath(path)).toBe(expected);
  });

  it('maps web-only legacy paths to their native equivalents', () => {
    expect(
      normalizeNativeIntentPath('https://www.groupi.gg/user/person-123')
    ).toBe('/profile/person-123');
    expect(normalizeNativeIntentPath('https://www.groupi.gg/events')).toBe('/');
  });

  it('preserves the native Better Auth callback for validated completion', () => {
    expect(
      normalizeNativeIntentPath(
        'groupi:///callback?cookie=session%3Dsecret&returnTo=%2Finvite%2Ftoken'
      )
    ).toBe('/callback?cookie=session%3Dsecret&returnTo=%2Finvite%2Ftoken');
  });

  it('allows the fixture login link only in an isolated E2E build', () => {
    vi.stubEnv('EXPO_PUBLIC_E2E_TESTING', 'true');

    expect(normalizeNativeIntentPath('groupi://e2e?code=one-time-code')).toBe(
      '/e2e?code=one-time-code'
    );
  });

  it('rejects the fixture login link in ordinary builds', () => {
    expect(normalizeNativeIntentPath('groupi://e2e?code=one-time-code')).toBe(
      '/'
    );
  });

  it.each([
    'https://evil.test/invite/token',
    'http://www.groupi.gg/invite/token',
    'https://user:password@www.groupi.gg/event/event-123',
    'https://www.groupi.gg/docs/api',
    'groupi://evil.test/event/event-123',
    'not a url',
  ])('fails closed for unsupported intent %s', path => {
    expect(normalizeNativeIntentPath(path)).toBe('/');
  });
});

it.each([
  ['groupi:///groups', '/groups'],
  ['https://groupi.gg/groups?tab=invited', '/groups?tab=invited'],
  ['groupi:///groups?tab=unknown', '/groups'],
  ['https://evil.test/groups?tab=invited', '/'],
])(
  'routes the Groups directory through the Expo handler for %s',
  async (path, expected) => {
    const { redirectSystemPath } = await import('../../app/+native-intent');
    expect(redirectSystemPath({ path, initial: true })).toBe(expected);
  }
);

it.each([
  ['/groups/group-123/settings', '/groups/group-123/settings'],
  ['/groups/group-123/settings/addons', '/groups/group-123/settings/addons'],
  ['/groups/group-123/settings/content', '/groups/group-123/settings/content'],
  [
    '/groups/group-123/settings/membership',
    '/groups/group-123/settings/membership',
  ],
  [
    '/groups/group-123/settings/admissions',
    '/groups/group-123/settings/admissions',
  ],
  ['/groups/group-123/settings/details', '/groups/group-123/settings/details'],
  [
    '/groups/group-123/settings/ownership',
    '/groups/group-123/settings/ownership',
  ],
  ['/groups/group-123/settings/addons/private', '/'],
  ['/groups/group-123/settings/content/private', '/'],
  ['/groups/group-123/settings/unknown', '/'],
])(
  'routes only the supported Group settings surfaces for %s',
  async (path, expected) => {
    const { redirectSystemPath } = await import('../../app/+native-intent');
    expect(
      redirectSystemPath({
        path: `https://www.groupi.gg${path}`,
        initial: true,
      })
    ).toBe(expected);
  }
);

it.each([
  '/groups/group-123/forms',
  '/groups/group-123/forms/create',
  '/groups/group-123/forms/policy',
  '/groups/group-123/forms/tool-123',
  '/groups/group-123/forms/tool-123/manage',
  '/groups/group-123/forms/tool-123/history',
  '/groups/group-123/forms/tool-123/results',
])('routes bounded Forms intent through actual Expo handler %s', async path => {
  const { redirectSystemPath } = await import('../../app/+native-intent');
  expect(redirectSystemPath({ path: `groupi://${path}`, initial: true })).toBe(
    path
  );
});
it.each([
  'https://groupi.gg/groups/group-123/forms/tool-123/history/private',
  'https://evil.test/groups/group-123/forms/tool-123/history',
])('actual Expo handler rejects unsupported Forms intent %s', async path => {
  const { redirectSystemPath } = await import('../../app/+native-intent');
  expect(redirectSystemPath({ path, initial: true })).toBe('/');
});

it.each([
  [
    'https://groupi.gg/groups/group-123/lists/new',
    '/groups/group-123/lists/create',
  ],
  [
    'https://groupi.gg/groups/group-123/lists/tool-123/settings',
    '/groups/group-123/lists/tool-123/manage',
  ],
])(
  'maps existing web List controls through production intent handler %s',
  async (path, expected) => {
    const { redirectSystemPath } = await import('../../app/+native-intent');
    expect(normalizeNativeIntentPath(path)).toBe(expected);
    expect(redirectSystemPath({ path, initial: true })).toBe(expected);
  }
);
it.each([
  'https://groupi.gg/groups/group-123/lists/tool-123/settings/private',
  'https://groupi.gg/groups/group-123/lists/tool-123/manage/private',
  'https://evil.test/groups/group-123/lists/tool-123/settings',
])('rejects unbounded or untrusted List intent %s', async path => {
  const { redirectSystemPath } = await import('../../app/+native-intent');
  expect(redirectSystemPath({ path, initial: true })).toBe('/');
});
