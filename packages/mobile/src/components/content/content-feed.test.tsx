import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { act, type ReactNode } from 'react';
import { router } from 'expo-router';
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Id } from 'convex/_generated/dataModel';
import { ContentFeed } from './content-feed';

const fixture = vi.hoisted(() => ({
  pinned: [] as unknown[],
  results: [] as unknown[],
  status: 'CanLoadMore',
  listFailure: false,
  loadMore: vi.fn(),
  setPinned: vi.fn(),
  showActionMenu: vi.fn(),
  showError: vi.fn(),
}));

vi.unmock('convex/_generated/api');
vi.mock('convex/react', () => ({
  useQuery: () => fixture.pinned,
  usePaginatedQuery: () => {
    if (fixture.listFailure) throw new Error('Unavailable feed');
    return {
      results: fixture.results,
      status: fixture.status,
      loadMore: fixture.loadMore,
    };
  },
  useMutation: () => fixture.setPinned,
}));
vi.mock('react-native', () => ({
  View: 'View',
  ScrollView: 'ScrollView',
  Platform: {
    OS: 'ios',
    select: (styles: { ios?: unknown; default?: unknown }) =>
      styles.ios ?? styles.default,
  },
  FlatList: ({
    data,
    renderItem,
    ListHeaderComponent,
    ListFooterComponent,
    ListEmptyComponent,
  }: {
    data: { id: string }[];
    renderItem: (args: { item: unknown }) => ReactNode;
    ListHeaderComponent: ReactNode;
    ListFooterComponent: ReactNode;
    ListEmptyComponent: ReactNode;
  }) => (
    <>
      {ListHeaderComponent}
      {data.length
        ? data.map(item => <div key={item.id}>{renderItem({ item })}</div>)
        : ListEmptyComponent}
      {ListFooterComponent}
    </>
  ),
}));
vi.mock('../ui/button', () => ({ Button: 'button' }));
vi.mock('../ui/text', () => ({ Text: 'span' }));
vi.mock('../ui/card', () => ({
  Card: 'div',
  CardHeader: 'div',
  CardTitle: 'h3',
  CardDescription: 'p',
}));
vi.mock('../ui/action-menu', () => ({
  useActionMenu: () => ({ showActionMenu: fixture.showActionMenu }),
}));
vi.mock('../posts/post-card', () => ({
  PostCard: ({ post }: { post: { title: string } }) => <h3>{post.title}</h3>,
}));
vi.mock('../groups/group-polls', () => ({
  InlineGroupPollVote: ({ toolId }: { toolId: string }) => (
    <button aria-label={`Vote in ${toolId}`} />
  ),
}));
vi.mock('../molecules/loading-state', () => ({
  LoadingState: ({ message }: { message: string }) => <span>{message}</span>,
}));
vi.mock('./content-card-actions', () => ({
  ContentCardActions: ({
    title,
    onPress,
  }: {
    title: string;
    onPress: () => void;
  }) => <button aria-label={`Actions for ${title}`} onClick={onPress} />,
}));
vi.mock('@groupi/shared/platform', () => ({
  toast: { error: fixture.showError },
}));

const require = createRequire(import.meta.url);
type Node = { type: unknown; props: Record<string, unknown> };
type Mounted = {
  root: { findAll: (predicate: (node: Node) => boolean) => Node[] };
  unmount: () => void;
};
const renderer = require(
  require.resolve('react-test-renderer', {
    paths: [
      dirname(require.resolve('@testing-library/react-native/package.json')),
    ],
  })
) as { create: (node: ReactNode) => Mounted };
let view: Mounted;

beforeEach(() => {
  vi.clearAllMocks();
  fixture.status = 'CanLoadMore';
  fixture.listFailure = false;
  fixture.pinned = [
    {
      kind: 'LIST',
      id: 'list',
      title: 'Packing list',
      pinnedAt: 5,
      createdAt: 1,
      canPin: true,
      pinRevision: 2,
    },
  ];
  fixture.results = [
    {
      kind: 'POLL',
      id: 'poll',
      title: 'Transport poll',
      createdAt: 4,
      canPin: true,
      pinRevision: 0,
    },
    {
      kind: 'FORM',
      id: 'form',
      title: 'Food preferences',
      createdAt: 3,
      canPin: true,
      pinRevision: 0,
    },
    {
      kind: 'POST',
      scope: 'EVENT',
      id: 'post',
      post: { title: 'Welcome post' },
      createdAt: 2,
      canPin: false,
      pinRevision: 0,
    },
    ...fixture.pinned,
  ];
});

afterEach(() => act(() => view?.unmount()));

function mountFeed() {
  act(() => {
    view = renderer.create(
      <ContentFeed
        parent={{ eventId: 'event' as Id<'events'> }}
        currentPersonId='member'
        header={<h2>Event details</h2>}
      />
    );
  });
}

function press(label: string) {
  const [button] = view.root.findAll(
    node =>
      node.type === 'button' &&
      (node.props['aria-label'] === label ||
        node.props.accessibilityLabel === label)
  );
  const handler = button.props.onClick ?? button.props.onPress;
  if (typeof handler !== 'function')
    throw new Error(`Missing handler for ${label}`);
  act(() => handler());
}

it('shows one mixed order and continuation with direct form, list, and inline poll controls', () => {
  mountFeed();

  expect(
    view.root
      .findAll(node => node.type === 'h3')
      .map(node => node.props.children)
  ).toEqual([
    'Packing list',
    'Transport poll',
    'Food preferences',
    'Welcome post',
  ]);
  expect(
    view.root.findAll(
      node =>
        node.type === 'button' && node.props['aria-label'] === 'Vote in poll'
    )
  ).toHaveLength(1);
  press('Fill out form: Food preferences');
  expect(router.push).toHaveBeenCalledWith('/event/event/forms/form');
  press('Open list: Packing list');
  expect(router.push).toHaveBeenCalledWith('/event/event/lists/list');
  press('Load more feed items');
  expect(fixture.loadMore).toHaveBeenCalledOnce();
});

it('lets a manager attempt a tool pin and surfaces the three-item limit', async () => {
  fixture.setPinned.mockRejectedValueOnce(
    new ConvexError({
      code: 'PIN_LIMIT',
      message: 'Three items are already pinned.',
    })
  );
  mountFeed();

  press('Actions for Transport poll');
  const [pin] = fixture.showActionMenu.mock.calls[0][0].options;
  expect(pin.label).toBe('Pin');
  await act(async () => {
    await pin.onPress();
  });
  expect(fixture.setPinned).toHaveBeenCalledWith({
    item: { kind: 'POLL', id: 'poll' },
    pinned: true,
    expectedRevision: 0,
  });
  expect(fixture.showError).toHaveBeenCalledWith(
    'Three items are already pinned.'
  );
});

it('keeps Event details available when the feed fails', () => {
  fixture.listFailure = true;
  const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    mountFeed();
    expect(
      view.root
        .findAll(node => node.type === 'h2')
        .map(node => node.props.children)
    ).toEqual(['Event details']);
    expect(
      view.root.findAll(
        node => node.type === 'span' && node.props.accessibilityRole === 'alert'
      )[0].props.children
    ).toBe('Could not load the feed.');
  } finally {
    logError.mockRestore();
  }
});
