import type { useQuery } from 'convex/react';
import type { FunctionArgs, FunctionReference } from 'convex/server';

interface EventHistoryApi {
  groupEvents: {
    queries: {
      getEventHistory: FunctionReference<'query'>;
      getEventContext: FunctionReference<'query'>;
    };
  };
}

export function isEventHistoryAccessError(error: unknown) {
  if (
    typeof error !== 'object' ||
    error === null ||
    Reflect.get(error, Symbol.for('ConvexError')) !== true
  )
    return false;
  let data: unknown = Reflect.get(error, 'data');
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return false;
    }
  }
  return (
    typeof data === 'object' &&
    data !== null &&
    'code' in data &&
    data.code === 'FORBIDDEN'
  );
}

export function createEventHistoryHooks<Api extends EventHistoryApi>(
  api: Api,
  hooks: { useQuery: typeof useQuery }
) {
  function useReadOnlyEventHistory(
    args: FunctionArgs<Api['groupEvents']['queries']['getEventHistory']>
  ) {
    const history = hooks.useQuery<
      Api['groupEvents']['queries']['getEventHistory']
    >(api.groupEvents.queries.getEventHistory, args);
    const context = hooks.useQuery<
      Api['groupEvents']['queries']['getEventContext']
    >(api.groupEvents.queries.getEventContext, args);
    if (context === undefined || history === undefined) return undefined;
    return context?.membershipId || context?.effectiveRole ? null : history;
  }
  return { useReadOnlyEventHistory };
}
