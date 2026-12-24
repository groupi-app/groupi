'use client';
import { useEffect, useReducer } from 'react';
import { formatLastSeen, type UserStatusType } from '@/lib/utils';

type Activity = {
  lastSeen?: number | null;
  status?: UserStatusType | 'OFFLINE';
  statusExpiresAt?: number;
};

// Share one clock across avatars and lists. Convex subscriptions only fire on writes.
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

export function useDisplayPresence(activity?: Activity | null, own = false) {
  const [, refresh] = useReducer((tick: number) => tick + 1, 0);
  const hasActivity = activity?.lastSeen != null;
  useEffect(() => {
    if (!hasActivity) return;
    listeners.add(refresh);
    timer ??= setInterval(() => listeners.forEach(update => update()), 30_000);
    return () => {
      listeners.delete(refresh);
      if (!listeners.size) {
        clearInterval(timer);
        timer = undefined;
      }
    };
  }, [hasActivity]);

  if (
    !activity ||
    (activity.status === 'OFFLINE' && activity.lastSeen === null)
  ) {
    return {
      text: 'Offline',
      isOnline: false,
      displayStatus: 'offline' as const,
    };
  }
  return formatLastSeen(
    activity.lastSeen,
    activity.status === 'OFFLINE' ? undefined : activity.status,
    activity.statusExpiresAt,
    own
  );
}
