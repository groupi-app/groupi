import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { act, Component, createElement, type ReactNode } from 'react';
import { ConvexError } from 'convex/values';
import { getFunctionName } from 'convex/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const require = createRequire(import.meta.url);
const renderer = require(
  require.resolve('react-test-renderer', {
    paths: [
      dirname(require.resolve('@testing-library/react-native/package.json')),
    ],
  })
);
const state = vi.hoisted(() => ({
  history: undefined as unknown,
  context: null as unknown,
  queries: vi.fn(),
}));
vi.unmock('react');
vi.unmock('convex/_generated/api');
vi.mock('@groupi/shared/hooks', async importOriginal => ({
  ...(await importOriginal<typeof import('@groupi/shared/hooks')>()),
}));
vi.mock('convex/react', () => ({
  useQuery: (ref: Parameters<typeof getFunctionName>[0]) => {
    state.queries(getFunctionName(ref));
    return getFunctionName(ref).endsWith(':getEventHistory')
      ? state.history
      : state.context;
  },
}));
vi.mock('uniwind', () => ({ withUniwind: (component: unknown) => component }));
vi.mock('../ui/back-button', () => ({ BackButton: 'BackButton' }));
vi.mock('../ui/text', () => ({ Text: 'Text' }));
vi.mock('../ui/safe-area-view', () => ({ SafeAreaView: 'SafeAreaView' }));
vi.mock('./event-detail-skeleton', () => ({
  EventDetailSkeleton: 'EventDetailSkeleton',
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
    return this.state.error
      ? createElement('ExistingRetry', { error: this.state.error.message })
      : this.props.children;
  }
}
function Denied({ error }: { error: Error }): never {
  throw error;
}
const denied = new ConvexError({
  code: 'FORBIDDEN',
  message: 'You are not a member of this event',
});
const views: ReturnType<typeof renderer.create>[] = [];
async function mount(error: Error = denied) {
  let view: ReturnType<typeof renderer.create>;
  await act(async () => {
    view = renderer.create(
      createElement(
        Outer,
        {},
        createElement(
          GroupEventHistoryBoundary,
          { eventId: 'event-1' },
          createElement(Denied, { error })
        )
      )
    );
  });
  views.push(view!);
  return view!;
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
afterEach(async () => {
  await act(async () => {
    views.splice(0).forEach(view => view.unmount());
  });
  vi.restoreAllMocks();
});
it('renders completed logistics without interactive private Event content', async () => {
  const view = await mount();
  const snapshot = JSON.stringify(view.toJSON());
  expect(snapshot).toContain('Completed gathering');
  expect(snapshot).toContain('Library');
  expect(snapshot).toContain('Reading Circle');
  expect(snapshot).toContain('Former Group');
  expect(snapshot).toContain('Read-only history');
  expect(snapshot).not.toContain('EventContentFeed');
  expect(snapshot).not.toContain('MemberList');
});
it('preserves the existing retry boundary when historical access is denied', async () => {
  state.history = null;
  const view = await mount();
  expect(view.root.findAllByType('ExistingRetry')).toHaveLength(1);
});
it('preserves operational failures without querying private history', async () => {
  const view = await mount(new Error('Transport failure'));
  expect(view.root.findAllByType('ExistingRetry')).toHaveLength(1);
  expect(state.queries).not.toHaveBeenCalled();
});
it('preserves active participation error behavior', async () => {
  state.context = { membershipId: 'current', effectiveRole: 'ATTENDEE' };
  const view = await mount();
  expect(view.root.findAllByType('ExistingRetry')).toHaveLength(1);
});
