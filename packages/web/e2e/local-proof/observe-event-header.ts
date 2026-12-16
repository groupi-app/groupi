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
  let firstUpdateAt: number | undefined;
  let headerSockets = 0;

  page.on('websocket', socket => {
    if (new URL(socket.url()).origin !== 'ws://localhost:3210') return;
    connected = true;
    const queryIds = new Set<number>();
    let socketSubscribed = false;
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
          if (!socketSubscribed) {
            socketSubscribed = true;
            headerSockets++;
          }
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
        if (title === updatedTitle) firstUpdateAt ??= performance.now();
      }
    });
  });

  function socketState() {
    if (firstUpdateAt !== undefined) return 'UPDATED';
    if (authError) return 'AUTH_ERROR';
    if (initial) return 'INITIAL_ONLY';
    if (subscribed) return 'NO_HEADER_VALUE';
    if (connected) return 'NO_HEADER_SUBSCRIPTION';
    return 'NO_SOCKET';
  }
  return () => {
    const age =
      firstUpdateAt === undefined
        ? undefined
        : performance.now() - firstUpdateAt;
    return {
      state: socketState(),
      multipleHeaderSockets: headerSockets > 1,
      age:
        age === undefined
          ? 'UNAVAILABLE'
          : age <= 250
            ? 'WITHIN_250MS'
            : age <= 2000
              ? 'WITHIN_2S'
              : 'OVER_2S',
    };
  };
}

export function observeObserverErrors(page: Page) {
  let category = 'NONE';
  page.on('pageerror', error => {
    if (/maximum update depth|Minified React error #185/i.test(error.message))
      category = 'REACT_DEPTH';
    else if (
      /transition.+(invalid|version|unexpected|out of order|mismatch)|invalid transition/i.test(
        error.message
      )
    )
      category = 'TRANSITION';
    else if (category === 'NONE') category = 'OTHER';
  });
  return () => category;
}

export async function classifyObserverTitle(
  page: Page,
  originalTitle: string,
  updatedTitle: string
) {
  try {
    return await page.getByTestId('event-title').evaluateAll(
      (elements, [original, updated]) => {
        if (elements.length === 0) return 'ABSENT';
        if (elements.length > 1) return 'MULTIPLE';
        const title = elements[0]?.textContent?.trim();
        if (title === original) return 'ORIGINAL';
        if (title === updated) return 'UPDATED';
        return 'OTHER';
      },
      [originalTitle, updatedTitle]
    );
  } catch {
    return 'UNAVAILABLE';
  }
}
