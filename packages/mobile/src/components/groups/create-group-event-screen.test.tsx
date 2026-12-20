import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { createElement, act, type ReactNode } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { getFunctionName } from 'convex/server';
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CreateEventRoute from '../../../app/create-event';
import GroupCreateEventRoute from '../../../app/groups/[groupId]/create-event';

const mocks = vi.hoisted(() => ({
  group: { name: 'Book club', canShareEvents: true },
  creation: { canCreate: false } as { canCreate: boolean } | undefined,
  create: vi.fn(),
}));

vi.unmock('@groupi/shared/hooks');
vi.unmock('convex/_generated/api');
vi.mock('convex/react', () => ({
  useQuery: (query: Parameters<typeof getFunctionName>[0]) => {
    if (getFunctionName(query) === 'groups/queries:getGroup') {
      return mocks.group;
    }
    if (getFunctionName(query) === 'groupEvents/queries:getCreationContext')
      return mocks.creation;
    throw new Error('Unexpected query in event creation');
  },
  useAction: () => vi.fn(),
  useMutation: (mutation: Parameters<typeof getFunctionName>[0]) =>
    getFunctionName(mutation) === 'events/mutations:createEvent'
      ? mocks.create
      : vi.fn(),
}));
vi.mock('@groupi/shared/platform', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock('@react-native-community/datetimepicker', () => ({
  default: 'DateTimePicker',
}));
vi.mock('react-native-calendars', () => ({ Calendar: 'Calendar' }));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Path: 'Path',
  G: 'G',
  ClipPath: 'ClipPath',
  Defs: 'Defs',
  Rect: 'Rect',
}));
vi.mock('lucide-react-native', () => ({
  X: 'Svg',
  Check: 'Svg',
  ChevronDown: 'Svg',
  ChevronDownIcon: 'Svg',
  ChevronUpIcon: 'Svg',
}));
vi.mock('react-native-screens', () => ({ FullWindowOverlay: 'View' }));
vi.mock('@rn-primitives/separator', () => ({ Root: 'View' }));
vi.mock('@rn-primitives/switch', () => ({ Root: 'Switch', Thumb: 'View' }));
vi.mock('@rn-primitives/dialog', () => ({
  Root: 'View',
  Trigger: 'Pressable',
  Portal: 'View',
  Close: 'Pressable',
}));
vi.mock('@rn-primitives/select', () => ({ Root: 'View', Group: 'View' }));
vi.mock('uniwind', () => ({
  useCSSVariable: () => 'transparent',
  withUniwind: (Component: unknown) => Component,
}));
vi.mock('@gorhom/bottom-sheet', () => ({
  BottomSheetModal: 'BottomSheetModal',
  BottomSheetView: 'BottomSheetView',
  BottomSheetBackdrop: 'BottomSheetBackdrop',
}));
vi.mock('react-native-reanimated', () => {
  const slide = { duration: vi.fn() };
  return {
    default: { View: 'View' },
    SlideInRight: slide,
    SlideInLeft: slide,
    SlideOutRight: slide,
    SlideOutLeft: slide,
    useReducedMotion: () => false,
  };
});

import { ActionMenuProvider } from '../ui/action-menu';

const require = createRequire(import.meta.url);
type TestNode = {
  type: unknown;
  props: Record<string, unknown>;
  children: Array<TestNode | string>;
};
type Mounted = {
  root: {
    findAll: (predicate: (node: TestNode) => boolean) => TestNode[];
    findByProps: (props: Record<string, unknown>) => TestNode;
    findAllByProps: (props: Record<string, unknown>) => TestNode[];
  };
  update: (element: ReactNode) => void;
  unmount: () => void;
};
const renderer = require(
  require.resolve('react-test-renderer', {
    paths: [
      dirname(require.resolve('@testing-library/react-native/package.json')),
    ],
  })
) as { create: (element: ReactNode) => Mounted };

let tree: Mounted;

function textContent(node: TestNode | string): string {
  return typeof node === 'string'
    ? node
    : node.children.map(textContent).join('');
}

function seesText(text: string) {
  return tree.root
    .findAll(node => node.type === 'Text')
    .some(node => textContent(node) === text);
}

async function mount(Route = GroupCreateEventRoute) {
  await act(async () => {
    tree = renderer.create(
      createElement(ActionMenuProvider, null, createElement(Route))
    );
  });
}

async function refreshGroupRoute() {
  await act(async () => {
    tree.update(
      createElement(
        ActionMenuProvider,
        null,
        createElement(GroupCreateEventRoute)
      )
    );
  });
}

async function press(name: string) {
  const buttons = tree.root.findAll(
    node =>
      node.type === 'Pressable' &&
      (node.props.role === 'button' ||
        node.props.accessibilityRole === 'button') &&
      (node.props.accessibilityLabel ?? textContent(node)) === name
  );
  expect(buttons).toHaveLength(1);
  await act(async () => {
    await (buttons[0].props.onPress as () => unknown)();
  });
}

function titleField() {
  return tree.root.findByProps({
    placeholder: 'Give your event a name',
    accessibilityLabel: 'Event Title *',
  });
}

async function enterTitle(title: string) {
  await act(async () => {
    (titleField().props.onChangeText as (value: string) => void)(title);
  });
  await press('Next');
}

async function reachUndatedReview() {
  await press('Decide later');
  await press('Next');
  await press('Next');
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
    run();
    return 1;
  });
  vi.mocked(useLocalSearchParams).mockReturnValue({ groupId: 'group-123' });
  mocks.group = { name: 'Book club', canShareEvents: true };
  mocks.creation = { canCreate: false };
  mocks.create.mockResolvedValue({ eventId: 'event-123' });
});

afterEach(async () => {
  await act(async () => tree?.unmount());
  vi.unstubAllGlobals();
});

it('waits for both permissions before choosing the available event types', async () => {
  mocks.creation = undefined;
  await mount();
  expect(seesText('Loading group…')).toBe(true);
  expect(seesText('Event Details')).toBe(false);

  mocks.creation = { canCreate: true };
  await refreshGroupRoute();
  expect(seesText('Event type')).toBe(true);
});

it('starts a fresh draft when the same route switches groups', async () => {
  mocks.creation = { canCreate: true };
  await mount();
  await press('Group Event');
  await enterTitle('Book club private draft');
  await reachUndatedReview();

  vi.mocked(useLocalSearchParams).mockReturnValue({ groupId: 'group-456' });
  mocks.group = { name: 'Chess club', canShareEvents: true };
  await refreshGroupRoute();
  expect(seesText('Chess club')).toBe(true);
  expect(titleField().props.value).toBe('');
  expect(seesText('Private Group Event')).toBe(false);
  await enterTitle('Chess night');
  await reachUndatedReview();
  await press('Create Event');
  expect(mocks.create).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ groupId: 'group-456', title: 'Chess night' })
  );
  expect(mocks.create.mock.calls[0][0]).not.toHaveProperty('category');
});

it('creates an undated Group event through the standard mobile wizard', async () => {
  await mount();

  expect(seesText('Event Details')).toBe(true);
  expect(seesText('Visibility')).toBe(false);
  expect(seesText('Book club')).toBe(true);

  await enterTitle(' Game night ');
  await reachUndatedReview();
  expect(seesText('Date to be decided')).toBe(true);
  await press('Create Event');

  expect(mocks.create).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      groupId: 'group-123',
      title: 'Game night',
      visibility: 'PRIVATE',
      timezone: expect.any(String),
    })
  );
  const payload = mocks.create.mock.calls[0][0];
  expect(payload).not.toHaveProperty('chosenDateTime');
  expect(payload).not.toHaveProperty('potentialDateTimeOptions');
  expect(router.replace).toHaveBeenCalledWith('/event/event-123');
});

it('keeps the Group draft available after a rejected submission', async () => {
  mocks.create.mockRejectedValueOnce(
    new ConvexError({ code: 'FORBIDDEN', message: 'Private details' })
  );
  await mount();
  await enterTitle('Game night');
  await reachUndatedReview();
  await press('Create Event');

  expect(seesText('Game night')).toBe(true);
  expect(seesText('Private details')).toBe(false);
  expect(
    seesText('You no longer have permission to share events with this group.')
  ).toBe(true);
  expect(router.replace).not.toHaveBeenCalled();

  await press('Create Event');

  expect(mocks.create).toHaveBeenCalledTimes(2);
  expect(mocks.create.mock.calls[1][0]).toEqual(mocks.create.mock.calls[0][0]);
  expect(router.replace).toHaveBeenCalledWith('/event/event-123');
});

it('backs out of the undecided date path with the title intact and returns to the Group from a deep link', async () => {
  await mount();
  await enterTitle('Game night');
  await press('Decide later');
  await press('Go back');

  expect(seesText('Decide later')).toBe(true);
  await press('Go back');
  expect(titleField().props.value).toBe('Game night');

  vi.mocked(router.canGoBack).mockReturnValueOnce(false);
  await press('Go back');
  expect(router.replace).toHaveBeenCalledWith('/groups/group-123');
  expect(mocks.create).not.toHaveBeenCalled();
});

it('does not expose the wizard through a Group URL without sharing permission', async () => {
  mocks.group = { name: 'Book club', canShareEvents: false };
  await mount();

  expect(
    seesText('You don’t have permission to create events for this group.')
  ).toBe(true);
  expect(seesText('Event Details')).toBe(false);
  expect(mocks.create).not.toHaveBeenCalled();
});

it('keeps standalone visibility and date options when creating outside a Group', async () => {
  await mount(CreateEventRoute);
  expect(seesText('Visibility')).toBe(true);
  expect(seesText('Book club')).toBe(false);

  await enterTitle('Solo event');
  expect(seesText('Decide later')).toBe(false);
  await press('Choose a date myself');
  await press('Next');
  await press('Next');
  await press('Next');
  await press('Create Event');

  expect(mocks.create).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      title: 'Solo event',
      visibility: 'PRIVATE',
      chosenDateTime: expect.any(String),
    })
  );
  expect(mocks.create.mock.calls[0][0]).not.toHaveProperty('groupId');
  expect(router.replace).toHaveBeenCalledWith('/event/event-123');
});

it('creates a membership-bound Group Event when only Group creation is allowed', async () => {
  mocks.group = { name: 'Book club', canShareEvents: false };
  mocks.creation = { canCreate: true };
  await mount();
  expect(seesText('Event Details')).toBe(true);
  expect(seesText('Private Group Event')).toBe(true);
  await enterTitle('Members game night');
  await reachUndatedReview();
  await press('Create Event');
  expect(mocks.create).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      category: 'GROUP',
      groupId: 'group-123',
      visibility: 'PRIVATE',
      title: 'Members game night',
    })
  );
});

it('defaults to Independent Event when both paths are allowed and changes type without losing the title', async () => {
  mocks.creation = { canCreate: true };
  await mount();
  expect(seesText('Event type')).toBe(true);
  await act(async () => {
    (titleField().props.onChangeText as (value: string) => void)('Kept draft');
  });
  await press('Group Event');
  expect(titleField().props.value).toBe('Kept draft');
  expect(seesText('Private Group Event')).toBe(true);
  await press('Independent Event');
  expect(titleField().props.value).toBe('Kept draft');
  expect(seesText('Private Group Event')).toBe(false);
  await press('Next');
  await reachUndatedReview();
  await press('Create Event');
  expect(mocks.create.mock.calls[0][0]).not.toHaveProperty('category');
});

it('shows a safe Group creation error and retains the selected Group Event draft', async () => {
  mocks.creation = { canCreate: true };
  mocks.group = { name: 'Book club', canShareEvents: false };
  mocks.create.mockRejectedValueOnce(
    new ConvexError({ code: 'FORBIDDEN', message: 'Private details' })
  );
  await mount();
  await enterTitle('Members only');
  await reachUndatedReview();
  await press('Create Event');
  expect(
    seesText(
      'You no longer have permission to create Group Events for this group.'
    )
  ).toBe(true);
  expect(seesText('Private details')).toBe(false);
  expect(seesText('Members only')).toBe(true);
  await press('Create Event');
  expect(mocks.create.mock.calls[1][0]).toEqual(mocks.create.mock.calls[0][0]);
});
