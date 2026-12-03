import { GroupEventOrganizerRemoval } from './group-event-organizer-removal';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { ConvexReactClient } from 'convex/react';
import { getFunctionName } from 'convex/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { ConvexClientProvider } from '@/providers/convex-provider';
import { GroupEventOrganizerInvitation } from './group-event-organizer-invitation';
import { GroupEventAssociation } from './group-event-association';
import { GroupEventOrganizerOfferAction } from './group-event-organizer-offer-action';
import { TooltipProvider } from '@/components/ui/tooltip';

vi.unmock('convex/react');
vi.unmock('@/convex/_generated/api');
vi.unmock('@convex-dev/better-auth/react');
vi.mock('@/lib/convex', () => ({ isDevelopment: false }));
vi.mock('@/lib/auth-client', () => ({
  authClient: {
    useSession: () => ({
      data: { user: { id: 'viewer' }, session: { id: 'session' } },
      isPending: false,
    }),
    convex: { token: async () => ({ data: { token: 'fixture-token' } }) },
  },
}));
const eventId = 'event' as Id<'events'>;
const personId = 'recipient' as Id<'persons'>;
let context: Record<string, unknown> | null;
let offer: Record<string, unknown> | null;
const listeners = new Set<() => void>();
const writes: { name: string; args: unknown }[] = [];
beforeEach(() => {
  writes.length = 0;
  listeners.clear();
  context = {
    groupId: 'group',
    eligible: true,
    isManager: false,
    effectiveRole: 'ATTENDEE',
    membershipId: 'membership',
  };
  offer = {
    eventId,
    offerId: 'offer',
    recipientId: personId,
    status: 'PENDING',
  };
  vi.spyOn(ConvexReactClient.prototype, 'watchQuery').mockImplementation(
    (...call) => {
      const [reference] = call;
      return {
        localQueryResult: () =>
          getFunctionName(reference).endsWith(':getMyOffer') ? offer : context,
        onUpdate: callback => {
          listeners.add(callback);
          return () => {
            listeners.delete(callback);
          };
        },
        journal: () => undefined,
      };
    }
  );
  vi.spyOn(ConvexReactClient.prototype, 'setAuth').mockImplementation(
    (_token, callback) => callback?.(true)
  );
  vi.spyOn(ConvexReactClient.prototype, 'clearAuth').mockImplementation(
    () => {}
  );
  vi.spyOn(ConvexReactClient.prototype, 'mutation').mockImplementation(
    async (...call) => {
      const [reference, args] = call;
      writes.push({ name: getFunctionName(reference), args });
      offer = { ...offer, status: args?.decision };
      for (const listener of listeners) listener();
      return offer;
    }
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function mount() {
  return render(
    <ConvexClientProvider>
      <GroupEventOrganizerInvitation eventId={eventId} personId={personId} />
    </ConvexClientProvider>
  );
}
it.each([true, false])(
  'links the owning Group only when the authorized context permits Group access (%s)',
  canOpenGroup => {
    context = { ...context, groupName: 'Readers', canOpenGroup };
    render(
      <ConvexClientProvider>
        <GroupEventAssociation eventId={eventId} />
      </ConvexClientProvider>
    );
    expect(screen.getByText('Group Event · Readers')).toBeInTheDocument();
    const link = screen.queryByRole('link', { name: 'Group Event · Readers' });
    if (canOpenGroup) expect(link).toHaveAttribute('href', '/groups/group');
    else expect(link).not.toBeInTheDocument();
  }
);
it('allows a nonparticipating Group manager to offer a named role', async () => {
  context = {
    ...context,
    effectiveRole: 'ORGANIZER',
    isManager: true,
    membershipId: null,
  };
  render(
    <ConvexClientProvider>
      <TooltipProvider>
        <GroupEventOrganizerOfferAction
          eventId={eventId}
          recipientId={personId}
          name='Avery'
        />
      </TooltipProvider>
    </ConvexClientProvider>
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Offer Organizer role to Avery' })
  );
  await waitFor(() =>
    expect(writes).toEqual([
      {
        name: 'groupEvents/organizerMutations:offer',
        args: { eventId, recipientId: personId },
      },
    ])
  );
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Organizer invitation created.'
  );
});
it('keeps named Event Organizers from offering other Organizer roles', () => {
  context = { ...context, effectiveRole: 'ORGANIZER', isManager: false };
  render(
    <ConvexClientProvider>
      <TooltipProvider>
        <GroupEventOrganizerOfferAction
          eventId={eventId}
          recipientId={personId}
          name='Avery'
        />
      </TooltipProvider>
    </ConvexClientProvider>
  );
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
it.each(['ACCEPTED', 'DECLINED'] as const)(
  'responds to the current person’s pending Organizer invitation with %s',
  async decision => {
    mount();
    fireEvent.click(
      screen.getByRole('button', {
        name: decision === 'ACCEPTED' ? 'Accept Organizer role' : 'Decline',
      })
    );
    await waitFor(() =>
      expect(writes).toEqual([
        {
          name: 'groupEvents/organizerMutations:respond',
          args: { eventId, offerId: 'offer', decision },
        },
      ])
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      decision === 'ACCEPTED'
        ? 'Organizer role accepted.'
        : 'Organizer invitation declined.'
    );
  }
);
it.each(['another person', 'no participation', 'no offer'] as const)(
  'hides invitation actions for %s',
  reason => {
    if (reason === 'another person') offer = { ...offer, recipientId: 'other' };
    if (reason === 'no participation')
      context = { ...context, membershipId: null };
    if (reason === 'no offer') offer = null;
    mount();
    expect(
      screen.queryByRole('button', { name: 'Accept Organizer role' })
    ).not.toBeInTheDocument();
    expect(writes).toEqual([]);
  }
);
it('retains a failed decision for retry and prevents duplicate clicks while pending', async () => {
  let reject: (error: Error) => void = () => {};
  vi.mocked(ConvexReactClient.prototype.mutation).mockImplementationOnce(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      })
  );
  mount();
  fireEvent.click(
    screen.getByRole('button', { name: 'Accept Organizer role' })
  );
  expect(screen.getByRole('button', { name: 'Decline' })).toBeDisabled();
  await act(async () => reject(new Error('temporarily unavailable')));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'temporarily unavailable'
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Accept Organizer role' })
  );
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Organizer role accepted.'
  );
});

it.each([false, true])(
  'resigns only a named Organizer and preserves derived manager access (%s)',
  async isManager => {
    context = {
      ...context,
      isManager,
      namedRole: 'ORGANIZER',
      effectiveRole: 'ORGANIZER',
    };
    render(
      <ConvexClientProvider>
        <GroupEventOrganizerRemoval eventId={eventId} />
      </ConvexClientProvider>
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Resign Organizer role' })
    );
    expect(
      screen.getByText(/Event participation and RSVP will stay unchanged/)
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Resign Organizer role' })
    );
    await waitFor(() =>
      expect(writes).toContainEqual({
        name: 'groupEvents/organizerMutations:resign',
        args: { eventId },
      })
    );
  }
);
it('does not offer resignation to derived authority without a named role', () => {
  context = {
    ...context,
    isManager: true,
    namedRole: null,
    effectiveRole: 'ORGANIZER',
    membershipId: null,
  };
  render(
    <ConvexClientProvider>
      <GroupEventOrganizerRemoval eventId={eventId} />
    </ConvexClientProvider>
  );
  expect(
    screen.queryByRole('button', { name: 'Resign Organizer role' })
  ).toBeNull();
});
it.each([false, true])(
  'requires Group manager authority to remove a named role (%s)',
  async isManager => {
    context = {
      ...context,
      isManager,
      namedRole: 'ORGANIZER',
      effectiveRole: 'ORGANIZER',
    };
    render(
      <ConvexClientProvider>
        <GroupEventOrganizerRemoval
          eventId={eventId}
          personId={personId}
          name='Alex'
        />
      </ConvexClientProvider>
    );
    const button = screen.queryByRole('button', {
      name: 'Remove Organizer role from Alex',
    });
    if (!isManager) {
      expect(button).toBeNull();
      return;
    }
    fireEvent.click(button!);
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove Organizer role' })
    );
    await waitFor(() =>
      expect(writes).toContainEqual({
        name: 'groupEvents/organizerMutations:revoke',
        args: { eventId, personId },
      })
    );
  }
);
it('keeps role removal available after a failed confirmation', async () => {
  context = { ...context, namedRole: 'ORGANIZER' };
  vi.mocked(ConvexReactClient.prototype.mutation).mockRejectedValueOnce(
    new Error('Please retry')
  );
  render(
    <ConvexClientProvider>
      <GroupEventOrganizerRemoval eventId={eventId} />
    </ConvexClientProvider>
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Resign Organizer role' })
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Resign Organizer role' })
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('Please retry');
  fireEvent.click(
    screen.getByRole('button', { name: 'Resign Organizer role' })
  );
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Event participation is unchanged'
  );
});
