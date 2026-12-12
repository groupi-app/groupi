import { Component, type ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConvexError } from 'convex/values';
import { getFunctionName } from 'convex/server';
vi.unmock('@/convex/_generated/api');
const state = vi.hoisted(() => ({
  history: undefined as unknown,
  context: null as unknown,
  queries: vi.fn(),
}));
vi.mock('convex/react', () => ({
  useQuery: (ref: Parameters<typeof getFunctionName>[0]) => {
    state.queries(getFunctionName(ref));
    return getFunctionName(ref).endsWith(':getEventHistory')
      ? state.history
      : state.context;
  },
}));
import { GroupEventHistoryBoundary } from './group-event-history-boundary';
class Outer extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    return this.state.error ? <p>Existing retry</p> : this.props.children;
  }
}
function Denied({ error }: { error: Error }): never {
  throw error;
}
const denied = new ConvexError({
  code: 'FORBIDDEN',
  message: 'You are not a member of this event',
});
function view(error: Error = denied, route = 'event-1:actor-1') {
  return (
    <Outer>
      <GroupEventHistoryBoundary key={route} eventId='event-1'>
        <Denied error={error} />
      </GroupEventHistoryBoundary>
    </Outer>
  );
}
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  state.history = {
    readOnly: true,
    formerGroupName: 'Reading Circle',
    event: {
      title: 'Completed gathering',
      location: 'Library',
      description: 'Historical description',
      chosenDateTime: null,
      timezone: 'UTC',
    },
  };
  state.context = null;
  state.queries.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('shows only canonical completed logistics when active Event access is denied', () => {
  render(view());
  expect(
    screen.getByRole('heading', { name: 'Completed gathering' })
  ).toBeVisible();
  expect(screen.getByText('Library')).toBeVisible();
  expect(screen.getByText('Former Group · Reading Circle')).toBeVisible();
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByText('Historical description')).toBeVisible();
  expect(screen.getByText('Completed Event · Read-only history')).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
  expect(state.queries.mock.calls.flat()).toEqual(
    expect.arrayContaining([
      'groupEvents/queries:getEventHistory',
      'groupEvents/queries:getEventContext',
    ])
  );
});
it('preserves the existing error behavior when history is unauthorized', () => {
  state.history = null;
  render(view());
  expect(screen.getByText('Existing retry')).toBeVisible();
  expect(screen.queryByText('Completed gathering')).toBeNull();
});
it('preserves operational failures without querying historical content', () => {
  render(view(new Error('Transport failure')));
  expect(screen.getByText('Existing retry')).toBeVisible();
  expect(state.queries).not.toHaveBeenCalled();
});
it('keeps current participant failures on the existing retry path', () => {
  state.context = {
    membershipId: 'live-membership',
    effectiveRole: 'ATTENDEE',
  };
  render(view());
  expect(screen.getByText('Existing retry')).toBeVisible();
});
it('resets retained denial when the Event or account key changes', () => {
  const { rerender } = render(view());
  expect(screen.getByText('Completed gathering')).toBeVisible();
  rerender(
    <Outer>
      <GroupEventHistoryBoundary key='event-2:actor-2' eventId='event-2'>
        <p>Current route</p>
      </GroupEventHistoryBoundary>
    </Outer>
  );
  expect(screen.getByText('Current route')).toBeVisible();
  expect(screen.queryByText('Completed gathering')).toBeNull();
});
