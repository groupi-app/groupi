import 'tsconfig-paths/register';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useQuery } from 'convex/react';
import type { Id } from '@/convex/_generated/dataModel';
import { useIsEventMuted } from './use-muting';

vi.mock('convex/react', () => ({
  useQuery: vi.fn((_query, args) =>
    args === 'skip' ? undefined : { isMuted: true }
  ),
  useMutation: vi.fn(),
}));
afterEach(cleanup);

it('skips personal mute state without participation and clears a previous Event state', () => {
  const { result, rerender } = renderHook(
    ({ eventId }: { eventId: Id<'events'> | undefined }) =>
      useIsEventMuted(eventId),
    {
      initialProps: { eventId: 'event' as Id<'events'> | undefined },
    }
  );
  expect(result.current.isMuted).toBe(true);
  rerender({ eventId: undefined });
  expect(vi.mocked(useQuery).mock.lastCall?.[1]).toBe('skip');
  expect(result.current.isMuted).toBe(false);
  expect(result.current.isLoading).toBe(false);
});
