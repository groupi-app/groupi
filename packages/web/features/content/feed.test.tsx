import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { ContentFeed } from './feed';

const form = {
  kind: 'FORM',
  id: 'form-one',
  title: 'Dietary needs',
  description: '',
  createdAt: 100,
  pinRevision: 0,
  canPin: true,
};

const fixture = vi.hoisted(() => ({
  results: [] as unknown[],
  pinned: [] as unknown[],
  loadMore: vi.fn(),
  pin: vi.fn(),
}));

vi.unmock('@/convex/_generated/api');
vi.mock('convex/react', () => ({
  useMutation: () => fixture.pin,
  usePaginatedQuery: () => ({
    results: fixture.results,
    status: 'CanLoadMore',
    loadMore: fixture.loadMore,
  }),
  useQuery: () => fixture.pinned,
}));
vi.mock('@/components/organisms/group-forms', () => ({
  GroupFormInteraction: () => <input aria-label='Draft response' />,
}));
vi.mock('@/components/organisms/group-lists', () => ({
  GroupListInteraction: () => <input aria-label='Draft list entry' />,
}));
vi.mock('@/components/organisms/group-polls', () => ({
  GroupPollInteraction: () => <h3>Poll</h3>,
}));

const groupId = 'group-one' as Id<'groups'>;

beforeEach(() => {
  vi.clearAllMocks();
  fixture.results = [form];
  fixture.pinned = [];
  fixture.pin.mockResolvedValue({ pinned: true, revision: 1 });
});

it('keeps an opened response mounted when its feed card is collapsed', async () => {
  const user = userEvent.setup();
  render(<ContentFeed parent={{ groupId }} renderPost={() => null} />);
  expect(screen.queryByLabelText('Draft response')).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Fill out form' }));
  await user.type(
    screen.getByRole('textbox', { name: 'Draft response' }),
    'Vegan'
  );
  await user.click(screen.getByRole('button', { name: 'Collapse form' }));
  expect(
    screen.queryByRole('textbox', { name: 'Draft response' })
  ).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Fill out form' }));
  expect(screen.getByRole('textbox', { name: 'Draft response' })).toHaveValue(
    'Vegan'
  );
});

it('shows a shared pin once, renders mixed cards, and uses one continuation control', async () => {
  const user = userEvent.setup();
  fixture.pinned = [{ ...form, pinnedAt: 200, pinRevision: 1 }];
  fixture.results = [
    { kind: 'POST', scope: 'GROUP', id: 'post-one', createdAt: 110 },
    form,
    { kind: 'LIST', id: 'list-one', title: 'Shopping', createdAt: 90 },
  ];
  const feed = (
    <ContentFeed parent={{ groupId }} renderPost={() => <h3>Discussion</h3>} />
  );
  render(feed);
  const headings = within(screen.getByRole('list')).getAllByRole('heading');
  expect(headings.map(heading => heading.textContent)).toEqual([
    'Dietary needs',
    'Discussion',
    'Shopping',
  ]);

  await user.click(
    screen.getByRole('button', { name: 'Actions for Dietary needs' })
  );
  await user.click(screen.getByRole('menuitem', { name: 'Unpin' }));
  expect(fixture.pin).toHaveBeenCalledWith({
    item: { kind: 'FORM', id: form.id },
    pinned: false,
    expectedRevision: 1,
  });
  await user.click(screen.getByRole('button', { name: 'Load more' }));
  expect(fixture.loadMore).toHaveBeenCalledTimes(1);
});
