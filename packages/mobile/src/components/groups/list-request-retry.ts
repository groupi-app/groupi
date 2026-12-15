import { useSyncExternalStore } from 'react';
import type { FunctionArgs } from 'convex/server';
import type { api } from 'convex/_generated/api';

// Preserve uncertain writes across native screen and page remounts within this
// app session. Callers scope each attempt to the authenticated user and list.
function createAttemptStore<Request>() {
  const attempts = new Map<string, Request>();
  const listeners = new Set<() => void>();
  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }
  function notify() {
    for (const listener of listeners) listener();
  }
  return function useAttempt(key: string) {
    const attempt = useSyncExternalStore(subscribe, () => attempts.get(key));
    return {
      attempt,
      begin(request: Request) {
        const previous = attempts.get(key);
        if (previous) return previous;
        attempts.set(key, request);
        notify();
        return request;
      },
      clear(request: Request) {
        if (attempts.get(key) !== request) return;
        attempts.delete(key);
        notify();
      },
    };
  };
}

export const useAddEntryAttempt =
  createAttemptStore<FunctionArgs<typeof api.groupLists.mutations.addEntry>>();
export const useBringClaimAttempt =
  createAttemptStore<
    FunctionArgs<typeof api.groupLists.mutations.setBringClaim>
  >();
