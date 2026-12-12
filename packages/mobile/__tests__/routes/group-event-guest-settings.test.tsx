import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { act, createElement } from 'react';
import { Alert } from 'react-native';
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
  header: {
    event: { category: 'GROUP' },
    effectiveRole: 'ORGANIZER',
    userMembership: null,
  },
  data: {
    enabled: true,
    canInvite: true,
    isDone: true,
    continueCursor: '',
    page: [
      {
        inviteId: 'invite',
        email: 'guest@example.com',
        status: 'PENDING',
        delivery: 'FAILED',
      },
    ],
  },
  policy: vi.fn(),
  send: vi.fn(),
  revoke: vi.fn(),
  retry: vi.fn(),
}));
vi.unmock('react');
vi.unmock('@groupi/shared/hooks');
vi.mock('uniwind', () => ({
  withUniwind: (component: unknown) => component,
  useCSSVariable: () => 'transparent',
}));
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ eventId: 'event' }),
}));
vi.mock('../../src/components/templates/detail-screen-template', () => ({
  DetailScreenTemplate: ({ children }: { children: unknown }) => children,
}));
vi.mock('../../src/hooks/use-events', () => ({
  useEventHeader: () => state.header,
}));
vi.mock('../../src/hooks/use-group-event-guests', () => ({
  useGroupEventGuests: () => state.data,
  useSetGroupEventGuestPolicy: () => state.policy,
  useSendGroupEventGuestInvitation: () => state.send,
  useRevokeGroupEventGuestInvitation: () => state.revoke,
  useRetryGroupEventGuestInvitation: () => state.retry,
}));
import { GroupEventGuestSettingsScreen } from '../../src/components/events/group-event-guest-settings';
import EventSettingsScreen from '../../app/event/[eventId]/settings';
beforeEach(() => {
  vi.clearAllMocks();
  state.header = {
    event: { category: 'GROUP' },
    effectiveRole: 'ORGANIZER',
    userMembership: null,
  };
});
function button(view: ReturnType<typeof renderer.create>, label: string) {
  return view.root.findAll(
    (node: { type: unknown; props: Record<string, unknown> }) =>
      node.type === 'Pressable' && node.props.accessibilityLabel === label
  )[0];
}
it('gives a Group manager the applicable settings without Event attendance', async () => {
  let view: ReturnType<typeof renderer.create>;
  await act(async () => {
    view = renderer.create(createElement(EventSettingsScreen));
  });
  for (const label of [
    'Details',
    'Date & Time',
    'Add-ons',
    'Permissions',
    'External guests',
  ])
    expect(button(view, label)).toBeDefined();
  for (const label of ['Admission', 'Review applications', 'Event audiences'])
    expect(button(view, label)).toBeUndefined();
  await act(async () => view.unmount());
});

it('allows a derived manager and requires named confirmation for disabling and revoke', async () => {
  const alert = vi.spyOn(Alert, 'alert');
  let view: ReturnType<typeof renderer.create>;
  await act(async () => {
    view = renderer.create(createElement(GroupEventGuestSettingsScreen));
  });
  await act(async () =>
    button(view, 'Disable external guests').props.onPress()
  );
  expect(state.policy).not.toHaveBeenCalled();
  const disable = alert.mock.calls.at(-1);
  expect(disable?.[0]).toBe('Disable external guests?');
  expect(disable?.[1]).toContain('fresh invitations');
  await act(async () => disable?.[2]?.[1].onPress?.());
  expect(state.policy).toHaveBeenCalledWith({
    eventId: 'event',
    enabled: false,
    confirmGuestRemoval: true,
  });
  await act(async () =>
    button(view, 'Revoke invitation for guest@example.com').props.onPress()
  );
  const revoke = alert.mock.calls.at(-1);
  expect(revoke?.[1]).toContain('guest@example.com');
  expect(state.revoke).not.toHaveBeenCalled();
  await act(async () => revoke?.[2]?.[1].onPress?.());
  expect(state.revoke).toHaveBeenCalledWith({
    eventId: 'event',
    inviteId: 'invite',
  });
  await act(async () => view.unmount());
});

it('hides guest controls from an attendee and Independent Events', async () => {
  for (const header of [
    {
      event: { category: 'GROUP' },
      effectiveRole: 'ATTENDEE',
      userMembership: null,
    },
    {
      event: { category: 'INDEPENDENT' },
      effectiveRole: 'ORGANIZER',
      userMembership: null,
    },
  ]) {
    state.header = header;
    let view: ReturnType<typeof renderer.create>;
    await act(async () => {
      view = renderer.create(createElement(GroupEventGuestSettingsScreen));
    });
    expect(JSON.stringify(view.toJSON())).toContain(
      'Guest settings are unavailable'
    );
    expect(JSON.stringify(view.toJSON())).not.toContain('guest@example.com');
    await act(async () => view.unmount());
  }
});
