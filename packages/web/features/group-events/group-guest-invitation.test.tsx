import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getFunctionName } from 'convex/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { InviteDetails } from '@/app/(invite)/invite/[inviteId]/components/invite-details';
vi.mock('@/app/(invite)/invite/[inviteId]/components/invite-accept', () => ({
  AcceptInviteForm: () => null,
}));

const state = vi.hoisted(() => ({
  userId: 'recipient' as string | null,
  verify: vi.fn(),
  accept: vi.fn(),
  replace: vi.fn(),
  legacyQuery: vi.fn(),
}));
vi.unmock('@/convex/_generated/api');
vi.mock('convex/react', async original => ({
  ...(await original<typeof import('convex/react')>()),
  useQuery: state.legacyQuery,
  useConvexAuth: () => ({ isAuthenticated: !!state.userId, isLoading: false }),
  useMutation: (ref: Parameters<typeof getFunctionName>[0]) =>
    getFunctionName(ref).endsWith(':verifyPreview')
      ? state.verify
      : state.accept,
}));
vi.mock('@/lib/auth-client', () => ({
  useSession: () => ({
    data: state.userId ? { user: { id: state.userId } } : null,
    isPending: false,
  }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: state.replace }),
  useSearchParams: () => new URLSearchParams('kind=group-guest'),
}));
const event = {
  eventId: 'guest-event',
  title: 'Private gathering',
  description: 'Bring a book',
  location: 'Library',
  chosenDateTime: null,
  chosenEndDateTime: null,
  timezone: 'UTC',
};
beforeEach(() => {
  vi.clearAllMocks();
  state.userId = 'recipient';
  state.verify.mockResolvedValue({ state: 'READY', event });
  state.accept.mockResolvedValue({
    eventId: 'guest-event',
    role: 'ATTENDEE',
    rsvpStatus: 'PENDING',
  });
});

it('preserves the guest marker through sign-in without previewing private data', () => {
  state.userId = null;
  render(<InviteDetails inviteId='guest-token' />);
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/sign-in?redirect=%2Finvite%2Fguest-token%3Fkind%3Dgroup-guest'
  );
  expect(screen.queryByText('Private gathering')).not.toBeInTheDocument();
  expect(state.verify).not.toHaveBeenCalled();
  expect(state.legacyQuery).not.toHaveBeenCalled();
});

it('requires explicit acceptance after the verified logistics preview', async () => {
  render(<InviteDetails inviteId='guest-token' />);
  expect(await screen.findByText('Private gathering')).toBeVisible();
  expect(screen.getByText(/Pending RSVP/)).toBeVisible();
  expect(state.accept).not.toHaveBeenCalled();
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: 'Accept invitation' }));
  await waitFor(() =>
    expect(state.replace).toHaveBeenCalledWith('/event/guest-event')
  );
  expect(state.accept).toHaveBeenCalledExactlyOnceWith({
    token: 'guest-token',
  });
  expect(state.legacyQuery).not.toHaveBeenCalled();
});

it('shows neutral unavailable guidance for the wrong account and failed verification', async () => {
  state.verify.mockResolvedValue({ state: 'UNAVAILABLE' });
  render(<InviteDetails inviteId='guest-token' />);
  expect(await screen.findByText(/Invitation unavailable/)).toBeVisible();
  expect(screen.queryByText('Private gathering')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Accept invitation' })
  ).not.toBeInTheDocument();
  expect(state.accept).not.toHaveBeenCalled();
});

it('hides the previous account preview while verifying a changed account', async () => {
  const view = render(<InviteDetails inviteId='guest-token' />);
  expect(await screen.findByText('Private gathering')).toBeVisible();
  state.userId = 'other';
  state.verify.mockReturnValue(new Promise(() => {}));
  view.rerender(<InviteDetails inviteId='guest-token' />);
  expect(screen.queryByText('Private gathering')).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Checking invitation');
});

it('keeps rejected acceptance on the invitation with neutral retry feedback', async () => {
  state.accept.mockRejectedValue(new Error('private recipient identity'));
  render(<InviteDetails inviteId='guest-token' />);
  await userEvent
    .setup()
    .click(await screen.findByRole('button', { name: 'Accept invitation' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Invitation unavailable'
  );
  expect(
    screen.queryByText('private recipient identity')
  ).not.toBeInTheDocument();
  expect(state.replace).not.toHaveBeenCalled();
  expect(screen.queryByText('Private gathering')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled();
});

it('offers the existing Event after joined verification without accepting again', async () => {
  state.verify.mockResolvedValue({ state: 'JOINED', event, rsvpStatus: 'YES' });
  render(<InviteDetails inviteId='guest-token' />);
  expect(
    await screen.findByRole('link', { name: 'View event' })
  ).toHaveAttribute('href', '/event/guest-event');
  expect(
    screen.queryByRole('button', { name: 'Accept invitation' })
  ).not.toBeInTheDocument();
  expect(state.accept).not.toHaveBeenCalled();
});
