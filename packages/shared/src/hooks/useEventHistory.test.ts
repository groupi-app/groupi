import { expect, it } from 'vitest';
import { isEventHistoryAccessError } from './useEventHistory';

it('recognizes Convex access errors across installed SDK constructor boundaries', () => {
  class OtherSdkError extends Error {
    [Symbol.for('ConvexError')] = true;
    data = { code: 'FORBIDDEN' };
  }
  expect(isEventHistoryAccessError(new OtherSdkError())).toBe(true);
  expect(isEventHistoryAccessError(new Error('FORBIDDEN'))).toBe(false);
  expect(isEventHistoryAccessError({ data: { code: 'FORBIDDEN' } })).toBe(
    false
  );
  expect(
    isEventHistoryAccessError({
      [Symbol.for('ConvexError')]: true,
      data: { code: 'INTERNAL_ERROR' },
    })
  ).toBe(false);
});

it('accepts serialized Convex codes and retains malformed errors', () => {
  const tag = { [Symbol.for('ConvexError')]: true };
  expect(
    isEventHistoryAccessError({ ...tag, data: '{"code":"FORBIDDEN"}' })
  ).toBe(true);
  expect(isEventHistoryAccessError({ ...tag, data: 'FORBIDDEN' })).toBe(false);
  expect(isEventHistoryAccessError({ ...tag, data: null })).toBe(false);
});
