import { useEffect, useState } from 'react';
import { useQuery } from 'convex/react';
import type { FunctionReference } from 'convex/server';
import {
  normalizeUsername,
  USERNAME_TAKEN,
  USERNAME_RULES,
  validateUsername,
} from '../utils/username';

type AvailabilityQuery = FunctionReference<
  'query',
  'public',
  { username: string },
  { available: boolean; reason?: string }
>;

export function useUsernameAvailability(
  query: AvailabilityQuery,
  value: string,
  currentUsername?: string | null
) {
  const result = validateUsername(value);
  const username = result.username;
  const unchanged =
    !!username && normalizeUsername(currentUsername ?? '') === username;
  const candidate = unchanged ? undefined : username;
  const [debounced, setDebounced] = useState<string>();
  const [claimed, setClaimed] = useState<{
    username: string;
    observedTaken: boolean;
  }>();

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(candidate);
      setClaimed(value => (value?.username === candidate ? value : undefined));
    }, 500);
    return () => clearTimeout(timer);
  }, [candidate]);

  // Convex subscriptions are keyed by their arguments. Skip the previous key
  // during the debounce so its availability can never enable the new draft.
  const availability = useQuery(
    query,
    candidate && candidate === debounced ? { username: candidate } : 'skip'
  );
  const available = availability?.available;
  // A cached available result can outlive a rejected save. Wait until this
  // draft's subscription observes the claim before trusting availability again.
  if (claimed && candidate === claimed.username) {
    if (available === false && !claimed.observedTaken) {
      setClaimed({ ...claimed, observedTaken: true });
    } else if (available === true && claimed.observedTaken) {
      setClaimed(undefined);
    }
  }
  const status = !username
    ? 'invalid'
    : unchanged
      ? 'unchanged'
      : claimed?.username === username || available === false
        ? 'taken'
        : available === true
          ? 'available'
          : 'checking';
  const error =
    status === 'taken' ? USERNAME_TAKEN : value ? result.error : undefined;

  return {
    username,
    error,
    feedback:
      error ??
      (status === 'available'
        ? 'Username is available'
        : status === 'checking'
          ? 'Checking username availability…'
          : USERNAME_RULES),
    canSubmit: status === 'available' || status === 'unchanged',
    handleSaveError: (error: unknown, submitted: string) => {
      if (
        typeof error === 'object' &&
        error !== null &&
        'data' in error &&
        typeof error.data === 'object' &&
        error.data !== null &&
        'code' in error.data &&
        error.data.code === 'USERNAME_TAKEN'
      ) {
        setClaimed({
          username: submitted,
          observedTaken: candidate === submitted && available === false,
        });
        return true;
      }
      return false;
    },
  };
}
