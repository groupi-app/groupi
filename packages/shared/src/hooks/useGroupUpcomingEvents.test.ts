import { expect, it } from 'vitest';
import { combineGroupUpcomingEvents } from './useGroupUpcomingEvents';

it('advances both sources once and does not repeat an exhausted source', () => {
  const owned = {
    page: [{ event: { _id: 'owned' } }],
    isDone: true,
    continueCursor: '',
  };
  const shared = {
    page: [
      { event: { _id: 'owned' }, canWithdraw: true },
      { event: { _id: 'shared' }, canWithdraw: true },
    ],
    isDone: false,
    continueCursor: 'shared-next',
  };
  const first = combineGroupUpcomingEvents(owned, shared, null)!;
  expect(first.page).toEqual([
    { event: { _id: 'owned' }, canWithdraw: false },
    { event: { _id: 'shared' }, canWithdraw: true },
  ]);
  expect(first.nextCursor).toEqual({ owned: false, shared: 'shared-next' });
  expect(first.isDone).toBe(false);
  const next = combineGroupUpcomingEvents(
    undefined,
    {
      page: [{ event: { _id: 'last' }, canWithdraw: false }],
      isDone: true,
      continueCursor: '',
    },
    first.nextCursor
  );
  expect(next?.page.map(item => item.event._id)).toEqual(['last']);
  expect(next?.isDone).toBe(true);
});

it('waits for each requested source and preserves shared-only order', () => {
  const shared = {
    page: [
      { event: { _id: 'second' }, canWithdraw: false },
      { event: { _id: 'first' }, canWithdraw: false },
    ],
    isDone: true,
    continueCursor: '',
  };
  expect(combineGroupUpcomingEvents(undefined, shared, null)).toBeUndefined();
  expect(
    combineGroupUpcomingEvents(
      { page: [], isDone: true, continueCursor: '' },
      shared,
      null
    )?.page
  ).toEqual(shared.page);
});
