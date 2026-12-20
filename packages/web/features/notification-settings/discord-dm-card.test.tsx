import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { DiscordDmCard } from './discord-dm-card';

const test = vi.hoisted(() => vi.fn(async () => ({ success: true })));

vi.mock('convex/react', () => ({
  useAction: () => test,
  useMutation: () => vi.fn(),
  useQuery: () => ({
    status: 'off',
    accounts: [{ id: 'linked-discord', discordUserId: '1234567890' }],
    types: ['EVENT_REMINDER', 'DATE_CHOSEN', 'DATE_CHANGED', 'DATE_RESET'],
  }),
}));
vi.mock('@/convex/_generated/api', () => ({
  api: { notifications: { discordDm: {} } },
}));
vi.mock('@/lib/auth-client', () => ({ authClient: { linkSocial: vi.fn() } }));

it('reviews notification types before opting in and sending a test to the linked account', async () => {
  const user = userEvent.setup();
  render(<DiscordDmCard />);
  expect(
    screen.getByRole('checkbox', { name: 'Event reminders' })
  ).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'New posts' })).not.toBeChecked();
  expect(test).not.toHaveBeenCalled();

  await user.click(screen.getByRole('checkbox', { name: 'Event reminders' }));
  await user.click(
    screen.getByRole('button', { name: 'Send test and enable' })
  );
  expect(test).toHaveBeenCalledWith({
    linkedAccountId: 'linked-discord',
    types: ['DATE_CHOSEN', 'DATE_CHANGED', 'DATE_RESET'],
  });
});
