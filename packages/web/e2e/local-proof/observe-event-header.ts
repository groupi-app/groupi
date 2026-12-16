import type { Page } from '@playwright/test';

function decode(payload: string | Buffer) {
  try {
    return JSON.parse(payload.toString());
  } catch {
    return null;
  }
}

/** Observe only the expected local query and synthetic title values, in memory. */
export function observeEventHeader(
  page: Page,
  eventId: string,
  originalTitle: string,
  updatedTitle: string
) {
  let connected = false;
  let subscribed = false;
  let authError = false;
  let initial = false;
  let updated = false;

  page.on('websocket', socket => {
    if (new URL(socket.url()).origin !== 'ws://localhost:3210') return;
    connected = true;
    const queryIds = new Set<number>();
    socket.on('framesent', ({ payload }) => {
      const message = decode(payload);
      if (message?.type !== 'ModifyQuerySet') return;
      for (const item of message.modifications ?? []) {
        if (item.type === 'Remove') queryIds.delete(item.queryId);
        if (
          item.type === 'Add' &&
          item.udfPath === 'events/queries:getEventHeader' &&
          item.args?.[0]?.eventId === eventId
        ) {
          queryIds.add(item.queryId);
          subscribed = true;
        }
      }
    });
    socket.on('framereceived', ({ payload }) => {
      const message = decode(payload);
      if (message?.type === 'AuthError') authError = true;
      if (message?.type !== 'Transition') return;
      for (const item of message.modifications ?? []) {
        if (item.type !== 'QueryUpdated' || !queryIds.has(item.queryId))
          continue;
        const title = item.value?.event?.title;
        if (title === originalTitle) initial = true;
        if (title === updatedTitle) updated = true;
      }
    });
  });

  return () => {
    if (updated) return 'UPDATED';
    if (authError) return 'AUTH_ERROR';
    if (initial) return 'INITIAL_ONLY';
    if (subscribed) return 'NO_HEADER_VALUE';
    if (connected) return 'NO_HEADER_SUBSCRIPTION';
    return 'NO_SOCKET';
  };
}
