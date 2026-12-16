import type { Page } from '@playwright/test';
import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { observeObserverErrors } from '../e2e/local-proof/observe-event-header';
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
