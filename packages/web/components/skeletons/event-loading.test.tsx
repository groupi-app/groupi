import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventPage from '@/app/(event)/event/[eventId]/page';
import EventLoading from '@/app/(event)/event/[eventId]/loading';
import EventRouteLoading from '@/app/(event)/loading';
import { EventPageSkeleton } from './event-page-skeleton';

const fixture = vi.hoisted(() => ({
  loading: true,
  missingHeader: false,
  missingMembership: false,
  title: 'Picnic',
  description: 'Bring a blanket.',
  members: undefined as undefined | null | { event: { memberships: [] } },
  feedLoading: false,
}));
vi.mock('@/app/(event)/event/[eventId]/context', () => ({
  useEventData: () => ({
    isLoading: fixture.loading,
    headerData: fixture.missingHeader
      ? null
      : {
          event: {
            _id: 'event-one',
            title: fixture.title,
            description: fixture.description,
          },
          userMembership: fixture.missingMembership
            ? null
            : { role: 'ATTENDEE' },
          permissions: {},
        },
    membersData: fixture.members,
  }),
}));
vi.mock('@/app/(event)/event/[eventId]/components/event-header', () => ({
  EventHeader: ({
    data,
  }: {
    data: { event: { title: string; description: string } };
  }) => (
    <header>
      <h1>{data.event.title}</h1>
      <p>{data.event.description}</p>
    </header>
  ),
}));
vi.mock('@/app/(event)/event/[eventId]/components/member-list', () => ({
  MemberList: () => (
    <section aria-label='Private roster'>Member details</section>
  ),
}));
vi.mock('@/app/(event)/event/[eventId]/components/post-feed', () => ({
  PostFeed: () => (
    <section aria-label='Discussion'>
      <button aria-label='New content'>+ New</button>
      {fixture.feedLoading ? (
        <p role='status'>Loading feed</p>
      ) : (
        <p>Private discussion content</p>
      )}
    </section>
  ),
}));
vi.mock('@/features/addons/runtime', () => ({
  EventPlanningFeatures: () => (
    <section aria-label='Private planning'>Reminder choices</section>
  ),
  EventContentFeatures: () => (
    <section aria-label='Private participation'>Participation details</section>
  ),
}));

function assertLoadingContent(container: HTMLElement) {
  const status = screen.getByRole('status');
  expect(status).toHaveTextContent(/loading event/i);
  expect(status.closest('[aria-hidden="true"]')).toBeNull();
  expect(container.querySelector('[aria-busy="true"]')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Private roster')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Private planning')).not.toBeInTheDocument();
  expect(
    screen.queryByLabelText('Private participation')
  ).not.toBeInTheDocument();
}

beforeEach(() => {
  fixture.loading = true;
  fixture.missingHeader = false;
  fixture.missingMembership = false;
  fixture.title = 'Picnic';
  fixture.description = 'Bring a blanket.';
  fixture.members = undefined;
  fixture.feedLoading = false;
});
afterEach(cleanup);

describe('Event page loading content', () => {
  it.each([
    ['page query', () => <EventPageSkeleton />],
    ['route suspense', () => <EventLoading />],
    ['route group suspense', () => <EventRouteLoading />],
  ])('announces once and offers no fake actions for %s', (_name, Component) => {
    const { container } = render(<Component />);
    assertLoadingContent(container);
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it.each([
    ['Picnic', 'Bring a blanket.'],
    [
      'A very long private event title describing a full weekend of activities and shared plans',
      'Long private event details. '.repeat(12).trim(),
    ],
  ])(
    'replaces placeholders with settled content for %s',
    (title, description) => {
      fixture.title = title;
      fixture.description = description;
      const view = render(<EventPage />);
      assertLoadingContent(view.container);
      expect(screen.queryByText(title)).not.toBeInTheDocument();
      expect(screen.queryByText(description)).not.toBeInTheDocument();

      fixture.loading = false;
      fixture.members = { event: { memberships: [] } };
      view.rerender(<EventPage />);
      expect(
        screen.getByRole('heading', { level: 1, name: title })
      ).toBeVisible();
      expect(screen.getByText(description)).toBeVisible();
      expect(
        screen.getByRole('region', { name: 'Private roster' })
      ).toBeVisible();
      expect(screen.getByRole('button', { name: 'New content' })).toBeVisible();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(view.container.querySelector('[aria-busy="true"]')).toBeNull();
    }
  );

  it.each(['header', 'membership'])(
    'does not misrepresent a settled missing %s as indefinite loading',
    missing => {
      fixture.loading = false;
      fixture.members = null;
      fixture.missingHeader = missing === 'header';
      fixture.missingMembership = missing === 'membership';
      const { container } = render(<EventPage />);
      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.queryByRole('heading')).toBeNull();
      expect(screen.queryByRole('button')).toBeNull();
      expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    }
  );

  it('renders the member header with a restricted roster while the feed loads in place', () => {
    fixture.loading = false;
    fixture.members = null;
    fixture.feedLoading = true;
    const view = render(<EventPage />);
    expect(screen.getByRole('heading', { name: 'Picnic' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Loading feed');
    expect(screen.queryByRole('region', { name: 'Private roster' })).toBeNull();
    fixture.feedLoading = false;
    view.rerender(<EventPage />);
    expect(screen.getByRole('heading', { name: 'Picnic' })).toBeVisible();
    expect(screen.getByText('Private discussion content')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Private roster' })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
