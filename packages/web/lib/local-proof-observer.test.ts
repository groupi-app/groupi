import type { Page } from '@playwright/test';
import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import {
  observeEventHeader,
  observeObserverErrors,
} from '../e2e/local-proof/observe-event-header';
import { componentLogger } from './logger';

afterEach(() => vi.restoreAllMocks());

it.each([
  ['useGlobalUser must be used within a GlobalUserProvider', 'MISSING_CONTEXT'],
  [
    '[CONVEX Q(events/queries:getEventHeader)] Server Error',
    'CONVEX_EXCEPTION',
  ],
  ['Invalid time value', 'INVALID_TIME'],
  ['ChunkLoadError: Loading chunk 123 failed', 'SCRIPT_LOAD'],
  ['Minified React error #310', 'REACT_HOOKS'],
  ['Unknown failure with synthetic private data', 'OTHER'],
])(
  'classifies a serialized Event boundary error without a source map (%s)',
  (message, category) => {
    const emitter = new EventEmitter();
    const result = observeObserverErrors(emitter as unknown as Page);
    vi.spyOn(console, 'error').mockImplementation((text: string) => {
      emitter.emit('console', {
        type: () => 'error',
        text: () => text,
        args: () => [],
      });
    });

    const error = new Error(message);
    componentLogger.error('EventError', 'Error caught', {
      message: error.message,
      stack:
        'http://localhost:3000/_next/static/chunks/missing-synthetic-map.js:10:2',
      name: error.name,
    });

    expect(result()).toEqual({ category, source: 'UNRESOLVED' });
  }
);

it('reports only fixed query and reason labels for failed Convex socket queries', () => {
  const emitter = new EventEmitter();
  const result = observeEventHeader(
    emitter as unknown as Page,
    'fixture-event',
    'Original fixture title',
    'Updated fixture title'
  );
  const socket = Object.assign(new EventEmitter(), {
    url: () => 'ws://localhost:3210/api/sync',
  });
  emitter.emit('websocket', socket);
  socket.emit('framesent', {
    payload: JSON.stringify({
      type: 'ModifyQuerySet',
      modifications: [
        {
          type: 'Add',
          queryId: 1,
          udfPath: 'events/queries:getEventAttendeesData',
        },
        { type: 'Add', queryId: 2, udfPath: 'private/fixture:unknown' },
        {
          type: 'Add',
          queryId: 3,
          udfPath: 'users/queries:getCurrentUserData',
        },
        { type: 'Remove', queryId: 3 },
      ],
    }),
  });
  socket.emit('framereceived', {
    payload: JSON.stringify({
      type: 'Transition',
      modifications: [
        {
          type: 'QueryFailed',
          queryId: 1,
          errorMessage: 'Authentication required',
        },
        {
          type: 'QueryFailed',
          queryId: 2,
          errorMessage: 'private fixture value',
        },
        { type: 'QueryFailed', queryId: 3, errorMessage: 'permission denied' },
      ],
    }),
  });

  expect(result().queryFailures).toEqual([
    'EVENT_ATTENDEES_AUTH_REQUIRED',
    'OTHER_QUERY_OTHER',
  ]);
});
