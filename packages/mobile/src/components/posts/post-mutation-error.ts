import { ConvexError } from 'convex/values';

export function postMutationError(error: unknown, fallback: string) {
  const data: unknown = error instanceof ConvexError ? error.data : undefined;
  return data &&
    typeof data === 'object' &&
    'message' in data &&
    typeof data.message === 'string'
    ? data.message
    : fallback;
}
