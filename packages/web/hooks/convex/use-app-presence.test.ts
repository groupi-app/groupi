import 'tsconfig-paths/register';
import { act, renderHook } from '@testing-library/react';
import { getFunctionName } from 'convex/server';
import { afterEach, expect, it, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { useAppPresence } from './use-presence';

const state = vi.hoisted(() => ({
  active: true,
  mutation: vi.fn().mockResolvedValue({}),
}));
vi.mock('convex/react', () => ({ useConvex: () => state }));
vi.mock('@/providers/visibility-provider', () => ({
  useIsActive: () => state.active,
  useIsAway: () => !state.active,
  useIsOffline: () => false,
  useShouldPauseHeartbeats: () => !state.active,
}));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

it('refreshes active sessions before the cutoff, pauses when away, and updates on account changes', () => {
  vi.useFakeTimers();
  const writes = () =>
    state.mutation.mock.calls.filter(
      ([ref]) => getFunctionName(ref) === 'presence:updateLastSeen'
    ).length;
  const { rerender, unmount } = renderHook(
    (id: string) => useAppPresence(id as Id<'persons'>),
    { initialProps: 'first' }
  );
  expect(writes()).toBe(1);
  act(() => vi.advanceTimersByTime(299_000));
  expect(writes()).toBeGreaterThan(1);
  const beforePause = writes();
  state.active = false;
  rerender('first');
  act(() => vi.advanceTimersByTime(300_000));
  expect(writes()).toBe(beforePause);
  state.active = true;
  rerender('first');
  rerender('second');
  expect(writes()).toBe(beforePause + 2);
  unmount();
});
