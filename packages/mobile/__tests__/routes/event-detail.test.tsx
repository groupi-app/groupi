import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Keep newer shared SDK factories real; this legacy route fixture mocks only transport.
vi.mock('@groupi/shared/hooks', async importOriginal => ({
  ...(await importOriginal<typeof import('@groupi/shared/hooks')>()),
}));

const mocks = vi.hoisted(() => ({
  useQuery: vi.fn(),
}));

vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ eventId: 'event-123' }),
}));
vi.mock('convex/react', () => ({
  useQuery: mocks.useQuery,
  useMutation: () => vi.fn(),
}));
vi.mock('convex/_generated/api', async importOriginal => {
  const actual = await importOriginal<typeof import('convex/_generated/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      events: {
        ...actual.api.events,
        queries: {
          ...actual.api.events.queries,
          getEventHeader: 'getEventHeader',
          getEventAttendeesData: 'getEventAttendeesData',
        },
      },
    },
  };
});
vi.mock('../../src/hooks/use-addons', () => ({
  useEventAddons: () => [{ addonType: 'reminders' }],
}));
vi.mock('../../src/lib/event-access-policy', () => ({
  canRoleViewAttendeeList: () => true,
}));
vi.mock('../../src/components/events/event-header', () => ({
  EventHeader: 'EventHeader',
}));
vi.mock('../../src/components/events/member-list', () => ({
  MemberList: 'MemberList',
}));
vi.mock('../../src/components/events/event-content-feed', () => ({
  EventContentFeed: 'EventContentFeed',
}));
vi.mock('../../src/components/events/event-detail-skeleton', () => ({
  EventDetailSkeleton: 'EventDetailSkeleton',
}));
vi.mock('../../src/components/addons/event-features', () => ({
  EventPlanningFeatures: 'EventPlanningFeatures',
  EventParticipationFeatures: 'EventParticipationFeatures',
}));
vi.mock('../../src/components/ui/back-button', () => ({
  BackButton: 'BackButton',
}));
vi.mock('../../src/components/ui/empty-state', () => ({
  EmptyState: 'EmptyState',
}));
vi.mock('../../src/components/ui/safe-area-view', () => ({
  SafeAreaView: 'SafeAreaView',
}));

import { EventDetailScreen } from '../../app/event/[eventId]/index';

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (!isValidElement<Record<string, unknown>>(node)) {
    return Children.toArray(node).flatMap(elements);
  }
  return [node, ...elements(node.props.children as ReactNode)];
}

describe('event detail feed', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.useQuery.mockImplementation((query: string) => {
      if (query === 'getEventHeader') {
        return {
          event: { _id: 'event-123', title: 'Launch Party' },
          effectiveRole: 'ORGANIZER',
          viewerPersonId: 'person-current',
          userMembership: {
            role: 'ORGANIZER',
            person: { _id: 'person-current' },
          },
          permissions: {
            createPosts: 'EVERYONE',
            inviteMembers: 'MODERATOR',
            viewAttendeeList: 'EVERYONE',
          },
        };
      }
      return { event: { memberships: [] } };
    });
  });

  it('opens the mixed Event feed with the existing event details and participation above it', () => {
    const screen = EventDetailScreen();
    const tree = elements(screen);
    const feed = tree.find(element => element.type === 'EventContentFeed');

    expect(feed).toBeDefined();
    expect(feed?.props.eventId).toBe('event-123');
    expect(feed?.props.currentPersonId).toBe('person-current');
    expect(feed?.props.userRole).toBe('ORGANIZER');
    expect(feed?.props.eventPermissions).toEqual({
      createPosts: 'EVERYONE',
      inviteMembers: 'MODERATOR',
      viewAttendeeList: 'EVERYONE',
    });
    expect(tree.some(element => element.type === 'ScrollView')).toBe(false);
    const header = elements(feed?.props.header as ReactNode);
    expect(header.map(element => element.type)).toEqual(
      expect.arrayContaining([
        'EventHeader',
        'MemberList',
        'EventPlanningFeatures',
        'EventParticipationFeatures',
      ])
    );
    expect(
      header.some(element => element.props.accessibilityLabel === 'Event polls')
    ).toBe(false);
  });

  it('shows manager controls without attendance or participation controls for an unjoined Group manager', () => {
    mocks.useQuery.mockImplementation((query: string) => {
      if (query === 'getEventHeader')
        return {
          event: { _id: 'event-123', title: 'Group Event', category: 'GROUP' },
          effectiveRole: 'ORGANIZER',
          viewerPersonId: 'person-current',
          userMembership: null,
          permissions: {
            createPosts: 'EVERYONE',
            inviteMembers: 'MODERATOR',
            viewAttendeeList: 'EVERYONE',
          },
        };
      return { event: { memberships: [] } };
    });
    const feed = elements(EventDetailScreen()).find(
      element => element.type === 'EventContentFeed'
    );
    expect(feed?.props.currentPersonId).toBe('person-current');
    expect(feed?.props.userRole).toBe('ORGANIZER');
    const header = elements(feed?.props.header as ReactNode);
    expect(
      header.find(element => element.type === 'EventHeader')?.props.permissions
    ).toMatchObject({ canManage: true, canEdit: true });
    expect(
      header.some(element => element.type === 'EventParticipationFeatures')
    ).toBe(false);
    expect(
      header.some(element => element.props.personId === 'person-current')
    ).toBe(false);
  });
});
