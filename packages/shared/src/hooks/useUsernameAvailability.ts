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
  const [claimed, setClaimed] = useState<string>();

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(candidate);
      setClaimed(value => (value === candidate ? value : undefined));
    }, 500);
    return () => clearTimeout(timer);
  }, [candidate]);

  // Convex subscriptions are keyed by their arguments. Skip the previous key
  // during the debounce so its availability can never enable the new draft.
  const availability = useQuery(
    query,
    candidate && candidate === debounced ? { username: candidate } : 'skip'
  );
  const status = !username
    ? 'invalid'
    : unchanged
      ? 'unchanged'
      : claimed === username || availability?.available === false
        ? 'taken'
        : availability?.available === true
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
        setClaimed(submitted);
        return true;
      }
      return false;
    },
  };
}
