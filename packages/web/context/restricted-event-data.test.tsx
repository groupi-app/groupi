import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useQuery } from 'convex/react';
import {
  EventDataProvider,
  useEventData,
} from '@/app/(event)/event/[eventId]/context/event-data-context';
import { useEventAttendeesData } from '@/hooks/convex/use-events';
import EventPage from '@/app/(event)/event/[eventId]/page';

vi.mock('next/navigation', () => ({ useParams: () => ({}) }));
vi.mock('@/convex/_generated/api', () => ({
  api: {
    events: {
      queries: { getEventHeader: 'header', getEventAttendeesData: 'attendees' },
    },
  },
}));
vi.mock('@/hooks/convex', async () => import('@/hooks/convex/use-events'));
const { useAvailability } = vi.hoisted(() => ({ useAvailability: vi.fn() }));
vi.mock('@/hooks/convex/use-availability', () => ({
  useEventAvailabilityDataWithSkip: useAvailability,
}));
vi.mock('@/hooks/convex/use-posts', () => ({
  usePostDetailWithSkip: () => undefined,
}));
vi.mock('@/hooks/convex/use-replies', () => ({
  useRepliesByPostWithSkip: () => undefined,
}));
vi.mock('@/context/global-user-context', () => ({
  useGlobalUser: () => ({ isLoading: false }),
}));
vi.mock('@/app/(event)/event/[eventId]/components/event-header', () => ({
  EventHeader: () => <div>Event content</div>,
}));
vi.mock('@/app/(event)/event/[eventId]/components/member-list', () => ({
  MemberList: () => <div>Roster</div>,
}));
vi.mock('@/app/(event)/event/[eventId]/components/post-feed', () => ({
  PostFeed: () => <div>Discussion</div>,
}));
vi.mock('@/components/organisms/event-ownership-transfer', () => ({
  EventOwnershipTransfer: () => null,
}));
vi.mock('@/features/addons/runtime', () => ({
  EventPlanningFeatures: () => <div>Reminder preference</div>,
  EventContentFeatures: () => <div>Your details</div>,
}));
vi.mock('@/components/skeletons', () => ({
  EventPageSkeleton: () => <div>Loading event</div>,
}));

let role = 'ATTENDEE';
let headerLoading = false;
let derivedManager = false;
function State() {
  const { isMembersLoading, membersData } = useEventData();
  return (
    <div>
      {isMembersLoading
        ? 'Loading roster'
        : membersData === null
          ? 'Restricted roster'
          : 'Roster ready'}
    </div>
  );
}
beforeEach(() => {
  role = 'ATTENDEE';
  headerLoading = false;
  derivedManager = false;
  useAvailability.mockClear().mockReturnValue({});
  vi.mocked(useQuery).mockImplementation((query, args = undefined) => {
    if (args === 'skip') return undefined;
    if (String(query) === 'header')
      return headerLoading
        ? undefined
        : {
            event: {
              _id: 'event-1',
              category: derivedManager ? 'GROUP' : undefined,
            },
            effectiveRole: derivedManager ? 'ORGANIZER' : role,
            viewerPersonId: 'person-1',
            userMembership: derivedManager
              ? null
              : { role, person: { _id: 'person-1' } },
            permissions: {
              viewAttendeeList: 'ORGANIZER',
              createPosts: 'EVERYONE',
              inviteMembers: 'MODERATOR',
            },
          };
    if (String(query) === 'attendees') {
      if (headerLoading || (role !== 'ORGANIZER' && !derivedManager))
        throw new Error('You do not have permission to view the attendee list');
      return { event: { memberships: [] } };
    }
  });
});
afterEach(cleanup);
it('renders the authorized Group manager detail and roster without personal participation controls', () => {
  derivedManager = true;
  render(
    <EventDataProvider eventId='event-1'>
      <EventPage />
      <State />
    </EventDataProvider>
  );
  expect(screen.getByText('Event content')).toBeInTheDocument();
  expect(screen.getByText('Roster')).toBeInTheDocument();
  expect(screen.getByText('Discussion')).toBeInTheDocument();
  expect(screen.queryByText('Your details')).not.toBeInTheDocument();
  expect(screen.getByText('Roster ready')).toBeInTheDocument();
  expect(useAvailability).toHaveBeenLastCalledWith(null);
});
it('renders joined event participant features without querying a restricted roster or loading forever', () => {
  render(
    <EventDataProvider eventId='event-1'>
      <EventPage />
      <State />
    </EventDataProvider>
  );
  expect(screen.getByText('Event content')).toBeInTheDocument();
  expect(screen.getByText('Discussion')).toBeInTheDocument();
  expect(screen.getByText('Reminder preference')).toBeInTheDocument();
  expect(screen.getByText('Your details')).toBeInTheDocument();
  expect(screen.queryByText('Add-ons')).not.toBeInTheDocument();
  expect(screen.getByText('Restricted roster')).toBeInTheDocument();
  expect(screen.queryByText('Roster')).not.toBeInTheDocument();
  expect(screen.queryByText('Loading event')).not.toBeInTheDocument();
  expect(useAvailability).toHaveBeenLastCalledWith('event-1');
});
it('waits for permissions and drops roster data when permission is revoked', () => {
  headerLoading = true;
  const view = render(
    <EventDataProvider eventId='event-1'>
      <State />
    </EventDataProvider>
  );
  expect(screen.getByText('Loading roster')).toBeInTheDocument();
  headerLoading = false;
  role = 'ORGANIZER';
  view.rerender(
    <EventDataProvider eventId='event-1'>
      <State />
    </EventDataProvider>
  );
  expect(screen.getByText('Roster ready')).toBeInTheDocument();
  role = 'ATTENDEE';
  view.rerender(
    <EventDataProvider eventId='event-1'>
      <State />
    </EventDataProvider>
  );
  expect(screen.getByText('Restricted roster')).toBeInTheDocument();
});

it('protects direct roster consumers such as add-on pages', () => {
  function DirectConsumer() {
    const data = useEventAttendeesData(
      'event-1' as import('@/convex/_generated/dataModel').Id<'events'>
    );
    return (
      <div>{data === null ? 'Restricted add-on roster' : 'Roster data'}</div>
    );
  }
  render(<DirectConsumer />);
  expect(screen.getByText('Restricted add-on roster')).toBeInTheDocument();
});
