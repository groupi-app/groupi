import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useDisplayPresence } from './use-display-presence';

afterEach(() => vi.useRealTimers());

it('ages an open status through expiration and inactivity without another write', () => {
  vi.useFakeTimers();
  const lastSeen = Date.now();
  const { result, unmount } = renderHook(() =>
    useDisplayPresence({
      lastSeen,
      status: 'DO_NOT_DISTURB',
      statusExpiresAt: lastSeen + 60_000,
    })
  );
  expect(result.current.displayStatus).toBe('dnd');
  act(() => vi.advanceTimersByTime(60_000));
  expect(result.current.displayStatus).toBe('online');
  act(() => vi.advanceTimersByTime(240_000));
  expect(result.current.text).toBe('Last seen 5m ago');
  unmount();
});

it('distinguishes hidden activity from a user with no activity', () => {
  const { result } = renderHook(() => [
    useDisplayPresence({ status: 'OFFLINE', lastSeen: null }),
    useDisplayPresence({ status: 'OFFLINE', lastSeen: undefined }),
  ]);
  expect(result.current.map(value => value.text)).toEqual([
    'Offline',
    'Never seen',
  ]);
});
