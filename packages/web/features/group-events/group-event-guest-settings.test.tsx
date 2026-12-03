import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { GroupEventGuestSettings } from './group-event-guest-settings';

const state = vi.hoisted(() => ({
  data: {
    enabled: true,
    canInvite: true,
    isDone: true,
    continueCursor: '',
    page: [
      {
        inviteId: 'invite',
        email: 'guest@example.com',
        status: 'PENDING',
        delivery: 'FAILED',
      },
    ],
  },
  policy: vi.fn(),
  send: vi.fn(),
  revoke: vi.fn(),
  retry: vi.fn(),
}));
vi.mock('@/hooks/convex/use-group-event-guests', () => ({
  useGroupEventGuests: () => state.data,
  useSetGroupEventGuestPolicy: () => state.policy,
  useSendGroupEventGuestInvitation: () => state.send,
  useRevokeGroupEventGuestInvitation: () => state.revoke,
  useRetryGroupEventGuestInvitation: () => state.retry,
}));
const eventId = 'event' as Id<'events'>;
beforeEach(() => vi.clearAllMocks());

it('requires confirmation before disabling outside guest participation', async () => {
  render(<GroupEventGuestSettings eventId={eventId} />);
  const user = userEvent.setup();
  await user.click(
    screen.getByRole('button', { name: 'Disable external guests' })
  );
  expect(state.policy).not.toHaveBeenCalled();
  expect(screen.getByRole('alertdialog')).toHaveTextContent(
    'fresh invitations'
  );
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(state.policy).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole('button', { name: 'Disable external guests' })
  );
  await user.click(screen.getByRole('button', { name: 'Confirm' }));
  await waitFor(() =>
    expect(state.policy).toHaveBeenCalledWith({
      eventId,
      enabled: false,
      confirmGuestRemoval: true,
    })
  );
});

it('names the recipient in revoke confirmation and supports explicit failed-delivery retry', async () => {
  render(<GroupEventGuestSettings eventId={eventId} />);
  const user = userEvent.setup();
  expect(screen.getByText('Email delivery failed')).toBeVisible();
  await user.click(
    screen.getByRole('button', {
      name: 'Retry invitation to guest@example.com',
    })
  );
  await waitFor(() =>
    expect(state.retry).toHaveBeenCalledWith({ eventId, inviteId: 'invite' })
  );
  await user.click(
    screen.getByRole('button', {
      name: 'Revoke invitation for guest@example.com',
    })
  );
  expect(state.revoke).not.toHaveBeenCalled();
  expect(screen.getByRole('alertdialog')).toHaveTextContent(
    'guest@example.com'
  );
  await user.click(screen.getByRole('button', { name: 'Confirm' }));
  await waitFor(() =>
    expect(state.revoke).toHaveBeenCalledWith({ eventId, inviteId: 'invite' })
  );
});

it('reuses the recipient operation after a failed send and avoids adding an expiry', async () => {
  state.send
    .mockRejectedValueOnce(new Error('connection lost'))
    .mockResolvedValueOnce('invite');
  render(<GroupEventGuestSettings eventId={eventId} />);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Guest email'), 'New@Example.com');
  await user.click(screen.getByRole('button', { name: 'Send invitation' }));
  await screen.findByText(/could not be completed/);
  await user.click(screen.getByRole('button', { name: 'Send invitation' }));
  await waitFor(() => expect(state.send).toHaveBeenCalledTimes(2));
  expect(state.send.mock.calls[1][0]).toEqual(state.send.mock.calls[0][0]);
  expect(state.send.mock.calls[0][0]).toMatchObject({
    email: 'new@example.com',
    eventId,
  });
  expect(state.send.mock.calls[0][0]).not.toHaveProperty('expiresAt');
});
