import { act } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import GroupPage from '@/app/(groups)/groups/[groupId]/page';

const auth = vi.hoisted(() => ({ isAuthenticated: false, isLoading: true }));

vi.mock('next/navigation', () => ({
  useParams: () => ({ groupId: 'group-id' }),
}));
vi.mock('convex/react', () => ({
  useConvexAuth: () => auth,
}));
vi.mock('@/components/organisms/group-detail', () => ({
  GroupDetail: () => <h1>Group overview</h1>,
}));

it('hydrates the Group loading shell after Convex auth has resolved', async () => {
  const container = document.createElement('div');
  container.innerHTML = renderToString(<GroupPage />);
  document.body.append(container);
  expect(container.querySelector('[role=status]')?.textContent).toBe(
    'Loading…'
  );

  auth.isLoading = false;
  auth.isAuthenticated = true;
  const onRecoverableError = vi.fn();
  let root!: ReturnType<typeof hydrateRoot>;
  try {
    await act(async () => {
      root = hydrateRoot(container, <GroupPage />, { onRecoverableError });
    });
    expect(container.querySelector('h1')?.textContent).toBe('Group overview');
    expect(onRecoverableError).not.toHaveBeenCalled();
  } finally {
    if (root) await act(async () => root.unmount());
    container.remove();
  }
});
