import type { useQuery } from 'convex/react';
import type { FunctionArgs, FunctionReference } from 'convex/server';

export interface GroupUpcomingEventsCursor {
  owned: string | null | false;
  shared: string | null | false;
}

interface UpcomingApi {
  groupEvents: {
    discovery: { listOwnedGroupEvents: FunctionReference<'query'> };
  };
}

export function createGroupUpcomingEventHooks<Api extends UpcomingApi>(
  api: Api,
  hooks: { useQuery: typeof useQuery }
) {
  function useGroupOwnedEvents(
    args:
      | FunctionArgs<Api['groupEvents']['discovery']['listOwnedGroupEvents']>
      | 'skip'
  ) {
    return hooks.useQuery<
      Api['groupEvents']['discovery']['listOwnedGroupEvents']
    >(api.groupEvents.discovery.listOwnedGroupEvents, args);
  }
  return { useGroupOwnedEvents };
}

interface EventPage<Item> {
  page: Item[];
  isDone: boolean;
  continueCursor: string;
}

export function combineGroupUpcomingEvents<
  Owned extends { event: { _id: string } },
  Shared extends { event: { _id: string }; canWithdraw: boolean },
>(
  owned: EventPage<Owned> | undefined,
  shared: EventPage<Shared> | undefined,
  cursor: GroupUpcomingEventsCursor | null
) {
  const ownedCursor = cursor?.owned ?? null;
  const sharedCursor = cursor?.shared ?? null;
  if (
    (ownedCursor !== false && owned === undefined) ||
    (sharedCursor !== false && shared === undefined)
  )
    return undefined;
  const ownedPage =
    ownedCursor === false
      ? []
      : (owned?.page.map(item => ({ ...item, canWithdraw: false })) ?? []);
  const sharedPage = sharedCursor === false ? [] : (shared?.page ?? []);
  const seen = new Set(ownedPage.map(item => item.event._id));
  const page = [
    ...ownedPage,
    ...sharedPage.filter(item => !seen.has(item.event._id)),
  ];
  const nextCursor: GroupUpcomingEventsCursor = {
    owned:
      ownedCursor === false || owned?.isDone
        ? false
        : (owned?.continueCursor ?? false),
    shared:
      sharedCursor === false || shared?.isDone
        ? false
        : (shared?.continueCursor ?? false),
  };
  return {
    page,
    isDone: nextCursor.owned === false && nextCursor.shared === false,
    nextCursor,
  };
}
