import { getFunctionName, type FunctionReference } from 'convex/server';
import { Component, Suspense, type ReactNode } from 'react';
import userEvent from '@testing-library/user-event';
import EventError from '@/app/(event)/event/[eventId]/error';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventIdLayout from '@/app/(event)/event/[eventId]/layout';
import EventRouteLayout from '@/app/(event)/layout';
import { AuthenticatedLayout } from '@/components/auth/AuthenticatedLayout';

vi.mock('@/env.mjs', () => ({ env: {} }));
const fixture = vi.hoisted(() => ({
  pathname: '/event/event-fixture',
  preview: { status: 'disabled' } as Record<string, unknown> | null,
  linkSocial: vi.fn(),
  refresh: vi.fn(),
  join: vi.fn(),
  apply: vi.fn(),
  enrolled: false,
  loading: true,
  queryFailure: false,
  reset: vi.fn(),
  missing: false,
  member: true,
  authenticated: true,
  authPending: false,
  convexPending: false,
  onboarding: false as boolean | null | undefined,
  push: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: fixture.push }),
  usePathname: () => fixture.pathname,
}));
vi.mock('@/app/(event)/event/[eventId]/context', () => ({
  EventDataProvider: ({ children }: { children: ReactNode }) => children,
  useEventData: () => {
    if (fixture.queryFailure) throw new Error('Fixture query unavailable');
    return {
      isLoading: fixture.loading,
      headerData: fixture.missing
        ? null
        : fixture.loading
          ? undefined
          : {
              userMembership: fixture.member
                ? { role: 'ATTENDEE', person: { _id: 'fixture-person' } }
                : null,
            },
    };
  },
}));
vi.mock('@/features/event-settings', () => ({
  EventSettingsDraftProvider: ({ children }: { children: ReactNode }) =>
    children,
}));
vi.mock('@/features/addons/gating', () => ({
  EventAddonGate: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/lib/auth-client', () => ({
  authClient: { linkSocial: fixture.linkSocial },
  useSession: () => ({
    isPending: fixture.authPending,
    data: fixture.authenticated ? { user: { id: 'fixture-user' } } : null,
  }),
}));
vi.unmock('@/convex/_generated/api');
vi.mock('convex/react', () => ({
  useQuery: (ref: FunctionReference<'query'>) =>
    getFunctionName(ref) === 'users/queries:getCurrentUserData'
      ? { user: { _id: 'viewer' } }
      : {
          userId: 'viewer',
          events: fixture.enrolled ? [{ event: { _id: 'event-fixture' } }] : [],
        },
  useAction: (ref: FunctionReference<'action'>) => {
    switch (getFunctionName(ref)) {
      case 'discord/admission:preview':
        return fixture.refresh;
      case 'discord/admission:join':
        return fixture.join;
      case 'discord/admission:apply':
        return fixture.apply;
    }
    throw Error('Unexpected action');
  },
  useConvexAuth: () => ({
    isLoading: fixture.convexPending,
    isAuthenticated: fixture.authenticated,
  }),
}));
vi.mock('@/context/global-user-context', () => ({
  useNeedsOnboardingFromContext: () => ({ data: fixture.onboarding }),
}));

vi.mock('@/lib/logger', () => ({ componentLogger: { error: vi.fn() } }));

class EventErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    return this.state.error ? (
      <EventError error={this.state.error} reset={fixture.reset} />
    ) : (
      this.props.children
    );
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  fixture.preview = { status: 'member' };
  fixture.refresh.mockImplementation(async () => fixture.preview);
  fixture.enrolled = false;
  fixture.loading = true;
  fixture.queryFailure = false;
  fixture.missing = false;
  fixture.member = true;
  fixture.authenticated = true;
  fixture.authPending = false;
  fixture.convexPending = false;
  fixture.onboarding = false;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function mountEventLayout() {
  const params = Promise.resolve({ eventId: 'event-fixture' });
  const tree = () => (
    <EventErrorBoundary>
      <Suspense>
        <EventIdLayout params={params}>
          <h1>Private event title</h1>
        </EventIdLayout>
      </Suspense>
    </EventErrorBoundary>
  );
  let view: ReturnType<typeof render>;
  await act(async () => {
    view = render(tree());
  });
  return { view: view!, tree };
}

describe('Event query and route boundaries', () => {
  it('uses one inert page skeleton, then reveals the authorized route', async () => {
    const { view, tree } = await mountEventLayout();
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(/loading event/i);
    expect(
      view.container.querySelector('[aria-busy="true"]')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText('Private event title')).toBeNull();
    expect(fixture.push).not.toHaveBeenCalled();

    fixture.loading = false;
    view.rerender(tree());
    expect(
      screen.getByRole('heading', { name: 'Private event title' })
    ).toBeVisible();
    expect(screen.queryByRole('status')).toBeNull();
    expect(view.container.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('lets query failures reach the existing event error/retry boundary instead of loading forever', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { view, tree } = await mountEventLayout();
    expect(screen.getByRole('status')).toHaveTextContent(/loading event/i);
    fixture.queryFailure = true;
    view.rerender(tree());
    expect(
      screen.getByText(
        'We encountered an error while loading the event. Please try again.'
      )
    ).toBeVisible();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText('Private event title')).toBeNull();
    expect(view.container.querySelector('[aria-busy="true"]')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(fixture.reset).toHaveBeenCalledOnce();
  });

  it('links Discord from a restricted Event and returns to the same link', async () => {
    fixture.loading = false;
    fixture.missing = true;
    fixture.preview = { status: 'unlinked', guildName: 'Neighbors' };
    fixture.linkSocial.mockResolvedValue({ error: null });
    await mountEventLayout();
    expect(screen.getByText('Neighbors')).toBeVisible();
    expect(screen.queryByText('Private event title')).toBeNull();
    expect(fixture.push).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Link Discord' }));
    expect(fixture.linkSocial).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'discord',
        callbackURL: '/event/event-fixture',
      })
    );
  });

  it('shows only the limited preview and enters the Event after explicit join', async () => {
    fixture.loading = false;
    fixture.preview = {
      status: 'eligible',
      admissionMode: 'direct',
      event: {
        title: 'Picnic',
        description: 'Bring lunch',
        organizer: 'Maya',
        location: 'Secret address',
      },
    };
    await mountEventLayout();
    expect(screen.getByText('Picnic')).toBeVisible();
    expect(screen.getByText('Bring lunch')).toBeVisible();
    expect(screen.queryByText('Secret address')).toBeNull();
    expect(screen.queryByText('Private event title')).toBeNull();
    expect(fixture.join).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Join Event' }));
    expect(fixture.join).toHaveBeenCalledOnce();
    expect(await screen.findByText('Private event title')).toBeVisible();
  });
  it('keeps answers after failed verification and shows pending review after retry', async () => {
    fixture.preview = {
      status: 'eligible',
      admissionMode: 'approval',
      event: { title: 'Picnic' },
      questions: [
        { id: 'why', type: 'SHORT_ANSWER', label: 'Why join?', required: true },
      ],
    };
    fixture.apply.mockRejectedValueOnce(new Error('private details'));
    await mountEventLayout();
    expect(screen.queryByRole('button', { name: 'Join Event' })).toBeNull();
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Why join?' }),
      'Friends'
    );
    const submit = screen.getByRole('button', { name: 'Request approval' });
    await userEvent.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent(/try again/i);
    expect(screen.queryByText('private details')).toBeNull();
    expect(screen.queryByText('Picnic')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('textbox', { name: 'Why join?' })).toHaveValue(
      'Friends'
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Request approval' })
    );
    expect(fixture.apply).toHaveBeenLastCalledWith({
      eventId: 'event-fixture',
      answers: { why: 'Friends' },
    });
    expect(
      await screen.findByText(/application pending review/i)
    ).toBeVisible();
    expect(fixture.join).not.toHaveBeenCalled();
  });
  it('rechecks unavailable verification without requiring a new link or blocking other paths', async () => {
    fixture.preview = { status: 'unavailable', guildName: 'Neighbors' };
    await mountEventLayout();
    expect(screen.getByRole('alert')).toHaveTextContent(
      /temporarily unavailable/i
    );
    expect(screen.queryByRole('button', { name: 'Link Discord' })).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Other ways to join' })
    ).toHaveAttribute('href', '/event/event-fixture/preview');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(fixture.refresh).toHaveBeenCalledTimes(2);
  });
  it('opens existing memberships even when Discord admission is disabled', async () => {
    fixture.preview = { status: 'disabled' };
    fixture.enrolled = true;
    fixture.loading = false;
    await mountEventLayout();
    expect(screen.getByText('Private event title')).toBeVisible();
    expect(fixture.push).not.toHaveBeenCalled();
  });
  it.each(['missing', 'nonmember'] as const)(
    'preserves the %s redirect without exposing private children',
    async state => {
      fixture.loading = false;
      fixture.missing = state === 'missing';
      fixture.member = state !== 'nonmember';
      const { view } = await mountEventLayout();
      expect(fixture.push).toHaveBeenCalledWith('/events');
      expect(screen.queryByText('Private event title')).toBeNull();
      expect(view.container.querySelector('[aria-busy="true"]')).toBeNull();
    }
  );
});

describe('Event authentication boundary', () => {
  it.each(['session', 'convex', 'onboarding'] as const)(
    'uses the page skeleton while %s is unresolved, then settles',
    stage => {
      fixture.authPending = stage === 'session';
      fixture.convexPending = stage === 'convex';
      fixture.onboarding = stage === 'onboarding' ? undefined : false;
      const tree = () => (
        <EventRouteLayout>
          <h1>Private event title</h1>
        </EventRouteLayout>
      );
      const view = render(tree());
      expect(screen.getAllByRole('status')).toHaveLength(1);
      expect(screen.getByRole('status')).toHaveTextContent(/loading event/i);
      expect(screen.queryByText('Private event title')).toBeNull();
      fixture.authPending = false;
      fixture.convexPending = false;
      fixture.onboarding = false;
      view.rerender(tree());
      expect(
        screen.getByRole('heading', { name: 'Private event title' })
      ).toBeVisible();
      expect(screen.queryByRole('status')).toBeNull();
    }
  );

  it('keeps event content hidden while onboarding redirects and leaves other layout fallbacks unchanged', () => {
    fixture.onboarding = true;
    const view = render(
      <EventRouteLayout>
        <h1>Private event title</h1>
      </EventRouteLayout>
    );
    expect(screen.getByRole('status')).toHaveTextContent(/loading event/i);
    expect(screen.queryByText('Private event title')).toBeNull();
    view.unmount();

    fixture.authPending = true;
    render(
      <AuthenticatedLayout>
        <h1>Other private route</h1>
      </AuthenticatedLayout>
    );
    expect(screen.queryByText('Other private route')).toBeNull();
    expect(screen.queryByText(/loading event/i)).toBeNull();
  });

  it.each([
    ['/event/event-fixture', '/sign-in?redirect=%2Fevent%2Fevent-fixture'],
    ['//external.example', '/sign-in?redirect=%2Fevents'],
  ])(
    'keeps event content hidden and safely redirects signed-out visitors from %s',
    (pathname, destination) => {
      fixture.pathname = pathname;
      fixture.authenticated = false;
      render(
        <EventRouteLayout>
          <h1>Private event title</h1>
        </EventRouteLayout>
      );
      expect(screen.queryByText('Private event title')).toBeNull();
      expect(fixture.push).toHaveBeenCalledWith(destination);
    }
  );
});
