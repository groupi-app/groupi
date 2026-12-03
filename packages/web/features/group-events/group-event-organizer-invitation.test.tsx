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
