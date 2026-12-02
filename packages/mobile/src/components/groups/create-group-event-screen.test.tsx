import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { createElement, act, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Id } from 'convex/_generated/dataModel';

const { create, useGroup, replace } = vi.hoisted(() => ({
  create: vi.fn(),
  useGroup: vi.fn(),
  replace: vi.fn(),
}));

vi.mock('convex/react', () => ({ useMutation: () => create }));
vi.mock('../../hooks/use-groups', () => ({ useGroup }));
vi.mock('expo-router', () => ({ router: { replace } }));
vi.mock('@react-native-community/datetimepicker', () => ({
  default: 'DateTimePicker',
}));
vi.mock('../templates/detail-screen-template', () => ({
  DetailScreenTemplate: 'DetailScreenTemplate',
}));
vi.mock('../ui/button', () => ({ Button: 'Button' }));
vi.mock('../ui/text', () => ({ Text: 'Text' }));
vi.mock('../ui/input', () => ({ Input: 'Input' }));

import { CreateGroupEventScreen } from './create-group-event-screen';

const require = createRequire(import.meta.url);
type TestNode = { props: Record<string, unknown> };
type Mounted = {
  root: {
    findByProps: (props: Record<string, unknown>) => TestNode;
    findAllByProps: (props: Record<string, unknown>) => TestNode[];
  };
  unmount: () => void;
};
const renderer = require(
  require.resolve('react-test-renderer', {
    paths: [
      dirname(require.resolve('@testing-library/react-native/package.json')),
    ],
  })
) as { create: (element: ReactNode) => Mounted };

const groupId = 'group-123' as Id<'groups'>;
let tree: Mounted;

async function mount() {
  await act(async () => {
    tree = renderer.create(createElement(CreateGroupEventScreen, { groupId }));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  useGroup.mockReturnValue({ name: 'Book club', canShareEvents: true });
  create.mockResolvedValue({ eventId: 'event-123' });
});

afterEach(async () => {
  await act(async () => tree?.unmount());
});

it('creates a group event with just a name and opens it', async () => {
  await mount();
  await act(async () =>
    (
      tree.root.findByProps({ accessibilityLabel: 'Event name' }).props
        .onChangeText as (value: string) => void
    )(' Game night ')
  );
  const submit = tree.root.findByProps({ loadingText: 'Creating event…' });
  await act(async () => (submit.props.onPress as () => Promise<void>)());
  expect(create).toHaveBeenCalledExactlyOnceWith({
    groupId,
    title: 'Game night',
    timezone: expect.any(String),
    chosenDateTime: undefined,
    location: undefined,
    description: undefined,
  });
  expect(replace).toHaveBeenCalledWith('/event/event-123');
});

it('does not expose the form from a direct route without sharing permission', async () => {
  useGroup.mockReturnValue({ name: 'Book club', canShareEvents: false });
  await mount();
  expect(
    tree.root.findAllByProps({ accessibilityLabel: 'Event name' })
  ).toHaveLength(0);
  expect(create).not.toHaveBeenCalled();
});
