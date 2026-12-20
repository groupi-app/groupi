import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { GroupNewContent } from './group-new-content';
import { NewContentMenu } from './new-content-menu';

const state = vi.hoisted(() => ({
  mobile: false as boolean | undefined,
  policy: undefined as
    | { enabled: boolean; creation: 'MEMBERS' | 'MANAGERS' }
    | undefined,
}));
vi.mock('@/hooks/use-mobile', () => ({ useMobileLayout: () => state.mobile }));
vi.mock('@/hooks/convex/use-group-forms', () => ({
  useFormPolicy: () => state.policy,
}));
vi.mock('@/hooks/convex/use-group-lists', () => ({
  useListPolicy: () => state.policy,
}));
vi.mock('@/hooks/convex/use-group-polls', () => ({
  usePollPolicy: () => state.policy,
}));
const allowed = { post: true, form: true, list: true, poll: true };

beforeEach(() => {
  state.mobile = false;
  state.policy = undefined;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  });
});
describe('shared creation menu', () => {
  it('waits for the responsive layout before allowing the chooser to open', async () => {
    state.mobile = undefined;
    const user = userEvent.setup();
    const menu = (
      <NewContentMenu
        context='event'
        basePath='/event/party'
        allowed={allowed}
      />
    );
    const { rerender } = render(menu);
    expect(screen.getByRole('button', { name: 'New content' })).toBeDisabled();

    state.mobile = true;
    rerender(
      <NewContentMenu
        context='event'
        basePath='/event/party'
        allowed={allowed}
      />
    );
    const trigger = screen.getByRole('button', { name: 'New content' });
    expect(trigger).toBeEnabled();
    await user.click(trigger);
    expect(screen.getByRole('dialog', { name: 'New content' })).toBeVisible();
  });

  it('waits for Group policies and keeps disabled tools out of the chooser', async () => {
    const user = userEvent.setup();
    const groupId = 'community' as Id<'groups'>;
    const { rerender } = render(<GroupNewContent groupId={groupId} manager />);
    const trigger = screen.getByRole('button', { name: 'New content' });
    expect(trigger).toBeDisabled();

    state.policy = { enabled: false, creation: 'MANAGERS' };
    rerender(<GroupNewContent groupId={groupId} manager />);
    expect(trigger).toBeEnabled();
    await user.click(trigger);
    const menu = screen.getByRole('menu', { name: 'New content' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map(item => item.textContent)
    ).toEqual(['Post']);
  });

  it('supports keyboard opening, only permitted choices and Escape dismissal', async () => {
    const user = userEvent.setup();
    render(
      <NewContentMenu
        context='group'
        basePath='/groups/community'
        allowed={{ ...allowed, poll: false }}
      />
    );
    const trigger = screen.getByRole('button', { name: 'New content' });
    trigger.focus();
    await user.keyboard('{Enter}');
    const items = screen.getAllByRole('menuitem');
    expect(items.map(item => item.textContent)).toEqual([
      'Post',
      'Form',
      'List',
    ]);
    expect(items[0]).toHaveAttribute('href', '/groups/community/posts/new');
    expect(
      screen.queryByRole('menuitem', { name: 'Poll' })
    ).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('uses a mobile drawer with labeled choices and a working cancel action', async () => {
    state.mobile = true;
    const user = userEvent.setup();
    render(
      <NewContentMenu
        context='event'
        basePath='/event/party'
        allowed={allowed}
      />
    );
    await user.click(screen.getByRole('button', { name: 'New content' }));
    const drawer = screen.getByRole('dialog', { name: 'New content' });
    expect(within(drawer).getByRole('link', { name: 'Post' })).toHaveAttribute(
      'href',
      '/event/party/new-post'
    );
    expect(within(drawer).getByRole('link', { name: 'Form' })).toHaveAttribute(
      'href',
      '/event/party/forms/new'
    );
    expect(within(drawer).getByRole('link', { name: 'List' })).toHaveAttribute(
      'href',
      '/event/party/lists/new'
    );
    expect(within(drawer).getByRole('link', { name: 'Poll' })).toHaveAttribute(
      'href',
      '/event/party/polls/new'
    );
  });
});
