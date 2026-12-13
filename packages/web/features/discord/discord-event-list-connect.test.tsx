import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useQuery } from 'convex/react';
import { DiscordEventListConnect } from './discord-event-list-connect';

const auth = vi.hoisted(() => ({
  viewer: { isLoading: false, isAuthenticated: false },
  linkSocial: vi.fn(),
}));
vi.mock('convex/react', () => ({
  useConvexAuth: () => auth.viewer,
  useQuery: vi.fn(),
}));
vi.mock('@/convex/_generated/api', () => ({
  api: {
    discordInteractions: {
      link: { confirm: 'discordInteractions/link:confirm' },
    },
  },
}));
vi.mock('@/lib/auth-client', () => ({
  authClient: { linkSocial: auth.linkSocial },
}));

beforeEach(() => {
  auth.viewer.isAuthenticated = false;
  auth.linkSocial.mockReset().mockResolvedValue({});
  vi.mocked(useQuery).mockReset();
});

it('preserves the private Discord request through sign-in', () => {
  render(<DiscordEventListConnect state='signed-state' />);
  const href = screen
    .getByRole('link', { name: 'Continue to Groupi' })
    .getAttribute('href');
  const signIn = new URL(href ?? '', 'https://groupi.example');
  expect(signIn.pathname).toBe('/sign-in');
  expect(signIn.searchParams.get('redirect')).toBe(
    '/discord/connect?state=signed-state'
  );
  expect(useQuery).toHaveBeenLastCalledWith(expect.anything(), 'skip');
});

it('asks the signed-in person to confirm before resolving the link and opening Discord OAuth', async () => {
  auth.viewer.isAuthenticated = true;
  vi.mocked(useQuery).mockImplementation((...[, args]) =>
    args === 'skip' ? undefined : { status: 'link_required' }
  );
  render(<DiscordEventListConnect state='signed-state' />);

  expect(auth.linkSocial).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Confirm and see events' })
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Connect Discord account' })
  );

  await waitFor(() =>
    expect(auth.linkSocial).toHaveBeenCalledWith({
      provider: 'discord',
      callbackURL: '/discord/connect?state=signed-state',
      errorCallbackURL: '/discord/connect?state=signed-state',
    })
  );
});
