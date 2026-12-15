import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { act, createElement } from 'react';
import { getFunctionName } from 'convex/server';
import { beforeEach, expect, it, vi } from 'vitest';
const require = createRequire(import.meta.url);
const renderer = require(
  require.resolve('react-test-renderer', {
    paths: [
      dirname(require.resolve('@testing-library/react-native/package.json')),
    ],
  })
);
const state = vi.hoisted(() => ({
  signedIn: true,
  verify: vi.fn(),
  accept: vi.fn(),
  replace: vi.fn(),
  legacyQuery: vi.fn(),
}));
vi.unmock('react');
vi.unmock('convex/_generated/api');
vi.mock('uniwind', () => ({
  withUniwind: (component: unknown) => component,
  useCSSVariable: () => 'transparent',
}));
vi.mock('../../src/components/ui/user-avatar', () => ({
  UserAvatar: () => null,
}));
vi.mock('expo-router', () => ({
  router: { replace: state.replace },
  useLocalSearchParams: () => ({
    inviteId: 'guest-token',
    kind: 'group-guest',
  }),
}));
vi.mock('convex/react', () => ({
  useQuery: state.legacyQuery,
  useMutation: (ref: Parameters<typeof getFunctionName>[0]) =>
    getFunctionName(ref).endsWith(':verifyPreview')
      ? state.verify
      : state.accept,
}));
vi.mock('../../src/context/global-user-context', () => ({
  useGlobalUser: () => ({
    isAuthenticated: state.signedIn,
    isLoading: false,
    session: state.signedIn ? { user: { id: 'recipient' } } : null,
  }),
}));
import AcceptInviteScreen from '../../app/invite/[inviteId]';
const event = {
  eventId: 'guest-event',
  title: 'Private gathering',
  description: 'Bring a book',
  location: 'Library',
  chosenDateTime: null,
  chosenEndDateTime: null,
  timezone: 'UTC',
};
beforeEach(() => {
  vi.clearAllMocks();
  state.signedIn = true;
  state.verify.mockResolvedValue({ state: 'READY', event });
  state.accept.mockResolvedValue({
    eventId: 'guest-event',
    role: 'ATTENDEE',
    rsvpStatus: 'PENDING',
  });
});

it('keeps the guest return marker through sign-in without private queries', async () => {
  state.signedIn = false;
  let view: ReturnType<typeof renderer.create>;
  await act(async () => {
    view = renderer.create(createElement(AcceptInviteScreen));
  });
  const signIn = view.root.findAll(
    (node: { type: unknown; props: Record<string, unknown> }) =>
      node.type === 'Pressable' &&
      node.props.accessibilityLabel === 'Sign in to accept this invite'
  )[0];
  await act(async () => {
    signIn.props.onPress();
  });
  expect(state.replace).toHaveBeenCalledWith({
    pathname: '/(auth)/sign-in',
    params: { returnTo: '/invite/guest-token?kind=group-guest' },
  });
  expect(state.verify).not.toHaveBeenCalled();
  expect(state.legacyQuery).not.toHaveBeenCalled();
  await act(async () => view.unmount());
});

it('renders verified essentials then accepts explicitly with Pending attendance', async () => {
  let view: ReturnType<typeof renderer.create>;
  await act(async () => {
    view = renderer.create(createElement(AcceptInviteScreen));
  });
  expect(JSON.stringify(view.toJSON())).toContain('Private gathering');
  expect(JSON.stringify(view.toJSON())).toContain('Pending RSVP');
  expect(state.accept).not.toHaveBeenCalled();
  const accept = view.root.findAll(
    (node: { type: unknown; props: Record<string, unknown> }) =>
      node.type === 'Pressable' &&
      node.props.accessibilityLabel === 'Accept invitation'
  )[0];
  await act(async () => {
    await accept.props.onPress();
  });
  expect(state.accept).toHaveBeenCalledExactlyOnceWith({
    token: 'guest-token',
  });
  expect(state.replace).toHaveBeenCalledWith('/event/guest-event');
  expect(state.legacyQuery).not.toHaveBeenCalled();
  await act(async () => view.unmount());
});

it('keeps unavailable account results neutral without an acceptance control', async () => {
  state.verify.mockResolvedValue({ state: 'UNAVAILABLE' });
  let view: ReturnType<typeof renderer.create>;
  await act(async () => {
    view = renderer.create(createElement(AcceptInviteScreen));
  });
  expect(JSON.stringify(view.toJSON())).toContain('Invitation unavailable');
  expect(JSON.stringify(view.toJSON())).not.toContain('Private gathering');
  expect(
    view.root.findAll(
      (node: { type: unknown; props: Record<string, unknown> }) =>
        node.type === 'Pressable' &&
        node.props.accessibilityLabel === 'Accept invitation'
    )
  ).toHaveLength(0);
  expect(state.accept).not.toHaveBeenCalled();
  await act(async () => view.unmount());
});
