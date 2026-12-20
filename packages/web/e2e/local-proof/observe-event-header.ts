import type { Page } from '@playwright/test';
import { observerErrorSource } from './observer-error-source';

function decode(payload: string | Buffer) {
  try {
    return JSON.parse(payload.toString());
  } catch {
    return null;
  }
}

const queryLabels = new Map([
  ['events/queries:getEventHeader', 'EVENT_HEADER'],
  ['events/queries:getEventAttendeesData', 'EVENT_ATTENDEES'],
  ['availability/queries:getEventAvailabilityData', 'EVENT_AVAILABILITY'],
  ['posts/queries:getEventPostFeed', 'EVENT_POST_FEED'],
  ['addons/queries:getAddonCompletionStatus', 'ADDON_COMPLETION'],
  ['addons/queries:getEventAddons', 'EVENT_ADDONS'],
  ['users/queries:getCurrentUserData', 'CURRENT_USER'],
]);

function queryFailureReason(message: unknown) {
  if (typeof message !== 'string') return 'OTHER';
  if (
    /Authentication required|Unauthenticated|Not authenticated|not logged in/i.test(
      message
    )
  )
    return 'AUTH_REQUIRED';
  if (/permission|access denied|not a member|forbidden/i.test(message))
    return 'ACCESS_DENIED';
  if (/Event not found/i.test(message)) return 'EVENT_NOT_FOUND';
  if (/ArgumentValidationError|does not match validator/i.test(message))
    return 'ARGUMENT_VALIDATION';
  if (
    /Read limit|too many bytes read|too many documents read|too many reads/i.test(
      message
    )
  )
    return 'READ_LIMIT';
  return 'OTHER';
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
  const queryFailures = new Set<string>();

  page.on('websocket', socket => {
    if (new URL(socket.url()).origin !== 'ws://localhost:3210') return;
    connected = true;
    const headerQueryIds = new Set<number>();
    const queryLabelsById = new Map<number, string>();
    let socketSubscribed = false;
    socket.on('framesent', ({ payload }) => {
      const message = decode(payload);
      if (message?.type !== 'ModifyQuerySet') return;
      for (const item of message.modifications ?? []) {
        if (item.type === 'Remove') {
          headerQueryIds.delete(item.queryId);
          queryLabelsById.delete(item.queryId);
        }
        if (item.type === 'Add') {
          queryLabelsById.set(
            item.queryId,
            queryLabels.get(item.udfPath) ?? 'OTHER_QUERY'
          );
        }
        if (
          item.type === 'Add' &&
          item.udfPath === 'events/queries:getEventHeader' &&
          item.args?.[0]?.eventId === eventId
        ) {
          headerQueryIds.add(item.queryId);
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
        if (item.type === 'QueryFailed' && queryFailures.size < 12) {
          const label = queryLabelsById.get(item.queryId);
          if (label) {
            queryFailures.add(
              label + '_' + queryFailureReason(item.errorMessage)
            );
          }
        }
        if (item.type !== 'QueryUpdated' || !headerQueryIds.has(item.queryId))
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
      queryFailures: [...queryFailures],
      authError,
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

function observerErrorCategory(message: string) {
  if (/maximum update depth|Minified React error #185/i.test(message))
    return 'REACT_DEPTH';
  if (
    /transition.+(invalid|version|unexpected|out of order|mismatch)|invalid transition/i.test(
      message
    )
  )
    return 'TRANSITION';
  if (
    /must be used within (?:an? )?\w+Provider\b|could not find (?:a )?Convex client/i.test(
      message
    )
  )
    return 'MISSING_CONTEXT';
  if (/\[CONVEX [QMA]\(|\bConvexError\b/i.test(message))
    return 'CONVEX_EXCEPTION';
  if (/\bInvalid time value\b|\bdate value is not finite\b/i.test(message))
    return 'INVALID_TIME';
  if (
    /ChunkLoadError|Loading chunk .+ failed|Failed to load (?:external script|chunk)|Failed to fetch dynamically imported module/i.test(
      message
    )
  )
    return 'SCRIPT_LOAD';
  if (
    /invalid hook call|rendered (?:more|fewer) hooks|change in the order of Hooks|Minified React error #(?:300|310|321)\b/i.test(
      message
    )
  )
    return 'REACT_HOOKS';
  return 'OTHER';
}

export function observeObserverErrors(page: Page) {
  let observation = { category: 'NONE', source: 'UNRESOLVED' };
  function record(message: string, stack?: string) {
    const category = observerErrorCategory(message);
    const source = observerErrorSource(stack);
    if (
      observation.category === 'NONE' ||
      (observation.category === 'OTHER' && category !== 'OTHER') ||
      (observation.category === category &&
        observation.source === 'UNRESOLVED' &&
        source !== 'UNRESOLVED')
    ) {
      observation = { category, source };
    }
  }
  page.on('pageerror', error => record(error.message, error.stack));
  page.on('console', async message => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // EventError serializes its exception through the component logger.
    const boundary = text.match(
      /^(?:\[[^\]\r\n]{1,128}\] )?\[EventError\] Error caught (\{.{1,16384}\})$/
    );
    if (boundary) {
      const detail = decode(boundary[1]);
      if (typeof detail?.message === 'string') {
        record(
          detail.message,
          typeof detail.stack === 'string' ? detail.stack : undefined
        );
        return;
      }
    }
    record(text);
    for (const argument of message.args()) {
      try {
        const error = await argument.evaluate(value =>
          value instanceof Error
            ? { message: value.message, stack: value.stack }
            : null
        );
        if (error) record(error.message, error.stack);
      } catch {
        // A navigation may have disposed the console argument.
      }
    }
  });
  return () => observation;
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

export async function classifyObserverView(page: Page, event: string) {
  try {
    const url = new URL(page.url());
    const expected = new URL(event);
    if (url.origin !== expected.origin) return 'OTHER_ROUTE';
    if (url.pathname === '/sign-in') return 'SIGN_IN';
    if (url.pathname === '/onboarding') return 'ONBOARDING';
    if (url.pathname === '/events') return 'EVENT_LIST';
    if (url.pathname.startsWith(expected.pathname + '/'))
      return 'EVENT_SUBPAGE';
    if (url.pathname !== expected.pathname) return 'OTHER_ROUTE';
    if (await page.getByText('Redirecting to events…', { exact: true }).count())
      return 'EVENT_REDIRECT';
    if (
      await page
        .getByRole('heading', {
          name: /^(Something Went Wrong|Connection Error|Event Not Found|Sign In Required|Access Denied)$/,
        })
        .count()
    )
      return 'EVENT_ERROR';
    if (await page.getByText('Loading event…', { exact: true }).count())
      return 'EVENT_LOADING';
    return 'EVENT_ROUTE';
  } catch {
    return 'UNAVAILABLE';
  }
}

/** Record passive browser auth responses without inspecting any body or headers. */
export function observeObserverAuth(page: Page, origin: string) {
  type Health = 'UNSEEN' | 'OK' | 'HTTP_4XX' | 'HTTP_5XX' | 'OTHER' | 'NETWORK';
  const health: { SESSION: Health; TOKEN: Health } = {
    SESSION: 'UNSEEN',
    TOKEN: 'UNSEEN',
  };

  const failures = { ...health };

  function record(kind: keyof typeof health, result: Health) {
    health[kind] = result;
    if (result !== 'OK') failures[kind] = result;
  }

  function requestKind(requestUrl: string) {
    const url = new URL(requestUrl);
    if (url.origin !== origin) return null;
    if (url.pathname === '/api/auth/get-session') return 'SESSION';
    if (url.pathname === '/api/auth/convex/token') return 'TOKEN';
    return null;
  }

  page.on('response', response => {
    const kind = requestKind(response.url());
    if (!kind) return;
    const status = response.status();
    if (response.ok()) record(kind, 'OK');
    else if (status >= 500) record(kind, 'HTTP_5XX');
    else if (status >= 400) record(kind, 'HTTP_4XX');
    else record(kind, 'OTHER');
  });
  page.on('requestfailed', request => {
    const kind = requestKind(request.url());
    if (kind) record(kind, 'NETWORK');
  });

  return {
    reset() {
      health.SESSION =
        health.TOKEN =
        failures.SESSION =
        failures.TOKEN =
          'UNSEEN';
    },
    read: () => ({ latestHttp: { ...health }, failureSeen: { ...failures } }),
  };
}
