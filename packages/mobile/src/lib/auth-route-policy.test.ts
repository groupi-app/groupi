import { describe, expect, it } from 'vitest';

import {
  getAuthRouteDecision,
  getSafeAuthReturnPath,
} from './auth-route-policy';

describe('getSafeAuthReturnPath', () => {
  it.each([
    '/invite/invite-token',
    '/invite/invite-token?kind=group-guest',
    '/event/event-123/post/post-456',
    '/settings/privacy',
    '/profile/person-123',
    '/notifications',
    '/groups',
    '/groups?tab=invited',
    '/groups/group-123/settings',
    '/groups/group-123/settings/addons',
    '/groups/group-123/settings/membership',
    '/groups/group-123/settings/admissions',
    '/groups/group-123/settings/details',
    '/groups/group-123/settings/ownership',
    '/groups/group-123/lists',
    '/groups/group-123/lists/create',
    '/groups/group-123/lists/policy',
    '/groups/group-123/lists/tool-123',
    '/groups/group-123/lists/tool-123/manage',
    '/groups/group-123/lists/tool-123/own',
    '%2Finvite%2Finvite-token',
    '/',
  ])('allows internal app destination %s', destination => {
    expect(getSafeAuthReturnPath(destination)).toBe(
      destination === '%2Finvite%2Finvite-token'
        ? '/invite/invite-token'
        : destination
    );
  });

  it.each([
    'https://evil.test',
    '//evil.test/path',
    '/invite/token?redirect=https://evil.test',
    '/invite/token?kind=group-guest&redirect=https://evil.test',
    '/invite/token?kind=group-guest&kind=group-guest',
    '/invite/token?kind=unknown',
    '/groups?tab=invited&redirect=https://evil.test',
    '/groups?tab=unknown',
    '/groups/group-123/settings/unknown',
    '/groups/group-123/settings/addons/private',
    '/groups/group-123/settings/addons?redirect=https://evil.test',
    '/(auth)/sign-in',
    '/onboarding',
    '/unknown',
    '/event\\evil',
    'https%3A%2F%2Fevil.test',
    '%2F%2Fevil.test',
    '%E0%A4%A',
  ])('rejects unsafe destination %s', destination => {
    expect(getSafeAuthReturnPath(destination)).toBeNull();
  });
});

describe('getAuthRouteDecision', () => {
  const authenticated = {
    isLoading: false,
    isAuthenticated: true,
    needsOnboarding: false,
    pathname: '/event/event-123',
  };

  it('holds navigation while authentication is loading', () => {
    expect(
      getAuthRouteDecision({
        ...authenticated,
        isLoading: true,
        rootSegment: 'event',
      })
    ).toEqual({ kind: 'loading' });
  });

  it.each([
    ['g', '/g/group-123'],
    ['invite', '/invite/invite-token'],
  ])(
    'keeps the signed-out public route %s mounted during session refresh',
    (rootSegment, pathname) => {
      for (const isLoading of [false, true, false]) {
        expect(
          getAuthRouteDecision({
            isLoading,
            isAuthenticated: false,
            needsOnboarding: undefined,
            rootSegment,
            pathname,
          })
        ).toEqual({ kind: 'allow' });
      }
    }
  );

  it('continues to guard signed-out private Group routes during session refresh', () => {
    const state = {
      isAuthenticated: false,
      needsOnboarding: undefined,
      rootSegment: 'groups',
      pathname: '/groups/group-123/settings',
    };
    expect(getAuthRouteDecision({ ...state, isLoading: true })).toEqual({
      kind: 'loading',
    });
    expect(getAuthRouteDecision({ ...state, isLoading: false })).toEqual({
      kind: 'sign-in',
      returnTo: state.pathname,
    });
  });

  it('keeps sign-in mounted when the signed-out session refreshes', () => {
    for (const isLoading of [false, true, false]) {
      expect(
        getAuthRouteDecision({
          ...authenticated,
          isLoading,
          isAuthenticated: false,
          needsOnboarding: undefined,
          rootSegment: '(auth)',
          pathname: '/sign-in',
        })
      ).toEqual({ kind: 'allow' });
    }
  });

  it('allows signed-out auth and public invite routes', () => {
    for (const rootSegment of ['(auth)', 'invite']) {
      expect(
        getAuthRouteDecision({
          ...authenticated,
          isAuthenticated: false,
          needsOnboarding: undefined,
          rootSegment,
        })
      ).toEqual({ kind: 'allow' });
    }
  });

  it('redirects a signed-out protected deep link and retains its destination', () => {
    expect(
      getAuthRouteDecision({
        ...authenticated,
        isAuthenticated: false,
        needsOnboarding: undefined,
        rootSegment: 'event',
      })
    ).toEqual({ kind: 'sign-in', returnTo: '/event/event-123' });
  });

  it('preserves a safe auth destination through onboarding', () => {
    expect(
      getAuthRouteDecision({
        ...authenticated,
        needsOnboarding: true,
        rootSegment: '(auth)',
        pathname: '/sign-in',
        returnTo: '/invite/invite-token',
      })
    ).toEqual({ kind: 'onboarding', returnTo: '/invite/invite-token' });
  });

  it('moves fully onboarded users away from auth routes', () => {
    expect(
      getAuthRouteDecision({
        ...authenticated,
        rootSegment: '(auth)',
        pathname: '/sign-in',
      })
    ).toEqual({ kind: 'home' });
  });

  it('returns fully onboarded users to their retained safe destination', () => {
    expect(
      getAuthRouteDecision({
        ...authenticated,
        rootSegment: '(auth)',
        pathname: '/sign-in',
        returnTo: '/invite/invite-token',
      })
    ).toEqual({
      kind: 'return-to',
      destination: '/invite/invite-token',
    });
  });
});

it('retains bounded private Group application return paths', () => {
  expect(getSafeAuthReturnPath('/groups/group-123/apply')).toBe(
    '/groups/group-123/apply'
  );
  expect(getSafeAuthReturnPath('/groups/group-123/applications')).toBe(
    '/groups/group-123/applications'
  );
  expect(getSafeAuthReturnPath('/groups/group-123/apply/private')).toBeNull();
});

it('allows only the bounded Group shared Event surface return route', () => {
  expect(getSafeAuthReturnPath('/groups/group-123/events')).toBe(
    '/groups/group-123/events'
  );
  expect(getSafeAuthReturnPath('/groups/group-123/events/private')).toBeNull();
});

it.each([
  '/groups/group-123/polls',
  '/groups/group-123/polls/create',
  '/groups/group-123/polls/poll-123/history',
])('preserves bounded poll route %s', path =>
  expect(getSafeAuthReturnPath(path)).toBe(path)
);
it.each([
  '/groups/group-123/polls/poll-123/history/private',
  '/groups/group-123/polls/policy/private',
  '/groups/group-123/polls/poll-123/unknown',
])('rejects unknown nested poll route %s', path =>
  expect(getSafeAuthReturnPath(path)).toBeNull()
);

it.each([
  '/groups/group-123/forms',
  '/groups/group-123/forms/create',
  '/groups/group-123/forms/policy',
  '/groups/group-123/forms/tool-123',
  '/groups/group-123/forms/tool-123/manage',
  '/groups/group-123/forms/tool-123/history',
  '/groups/group-123/forms/tool-123/results',
])('preserves existing native Forms return route %s', path =>
  expect(getSafeAuthReturnPath(path)).toBe(path)
);
it.each([
  '/groups/group-123/forms/tool-123/history/private',
  '/groups/group-123/forms/policy/private',
  '/groups/group-123/forms/tool-123/unknown',
])('rejects unbounded Forms return route %s', path =>
  expect(getSafeAuthReturnPath(path)).toBeNull()
);
