import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { OnboardingRedirectWrapper } from '@/components/onboarding-redirect-wrapper';
import { OnboardingContent } from '@/app/(auth)/onboarding/onboarding-content';
const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  needsOnboarding: true,
  params: new URLSearchParams({
    redirect: '/oauth/consent?interactionId=trusted',
  }),
}));
vi.mock('@/env.mjs', () => ({
  env: { NEXT_PUBLIC_BASE_URL: 'https://ui.example' },
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/onboarding',
  useSearchParams: () => mocks.params,
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock('@/context/global-user-context', () => ({
  useGlobalUser: () => ({
    session: { user: { id: 'visitor' } },
    isSessionPending: false,
    needsOnboarding: mocks.needsOnboarding,
  }),
}));
vi.mock('@/convex/_generated/api', () => ({
  api: {
    users: {
      mutations: { completeOnboarding: 'complete' },
      queries: { checkUsernameAvailability: 'availability' },
    },
    auth: { queries: { getCurrentUser: 'account' } },
    delegatedApps: { hosted: { getAppearance: 'appearance' } },
  },
}));
it('a hosted new account needs only a pseudonymous username and returns to its bound consent', async () => {
  const complete = vi.fn().mockResolvedValue(null);
  vi.mocked(useMutation).mockReturnValue(complete as never);
  vi.mocked(useQuery).mockImplementation((...args) =>
    args[0] === ('appearance' as never)
      ? {
          appName: 'Reading Circle',
          providerName: 'Groupi',
          appearance: {
            brandName: 'Reading Circle',
            accent: '#991b1b',
            senderName: 'Reading Circle',
          },
        }
      : args[0] === ('availability' as never)
        ? args[1] === 'skip'
          ? undefined
          : { available: true }
        : { name: 'visitor@example.test' }
  );
  const user = userEvent.setup();
  mocks.push.mockClear();
  mocks.needsOnboarding = true;
  const surface = (
    <>
      <OnboardingContent />
      <OnboardingRedirectWrapper />
    </>
  );
  const { rerender } = render(surface);
  expect(
    screen.getByRole('heading', { name: 'Choose a pseudonymous username' })
  ).toBeInTheDocument();
  expect(screen.queryByLabelText('Display Name')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Bio')).not.toBeInTheDocument();
  await user.type(screen.getByLabelText('Username *'), 'nightowl');
  await screen.findByText('Username is available');
  await user.click(screen.getByRole('button', { name: 'Complete Setup' }));
  expect(complete).toHaveBeenCalledWith({
    username: 'nightowl',
    displayName: 'nightowl',
    pronouns: undefined,
    bio: undefined,
  });
  expect(mocks.push).not.toHaveBeenCalled();
  mocks.needsOnboarding = false;
  rerender(
    <>
      <OnboardingContent />
      <OnboardingRedirectWrapper />
    </>
  );
  expect(mocks.push).toHaveBeenCalledTimes(1);
  expect(mocks.push).toHaveBeenCalledWith(
    '/oauth/consent?interactionId=trusted'
  );
});

it('only enables setup for the latest checked username and keeps the draft on a claim conflict', async () => {
  const replies = new Map<string, { available: boolean }>();
  const complete = vi
    .fn()
    .mockRejectedValue(new ConvexError({ code: 'USERNAME_TAKEN' }));
  vi.mocked(useMutation).mockReturnValue(complete as never);
  vi.mocked(useQuery).mockImplementation((...args) => {
    const params: unknown = args[1];
    if (
      args[0] === ('availability' as never) &&
      params &&
      typeof params === 'object' &&
      'username' in params
    ) {
      return replies.get(String(params.username));
    }
    return undefined;
  });

  const { rerender } = render(<OnboardingContent />);
  const input = screen.getByLabelText('Username *');
  const button = screen.getByRole('button', { name: 'Complete Setup' });
  const change = (value: string) =>
    fireEvent.change(input, { target: { value } });
  change('ab');
  expect(screen.getByText(/between 3 and 50/)).toBeInTheDocument();
  expect(button).toBeDisabled();
  change('x'.repeat(51));
  expect(screen.getByText(/between 3 and 50/)).toBeInTheDocument();
  change('with.period');
  expect(screen.getByText(/can only contain/)).toBeInTheDocument();

  change('first-name');
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 550));
  });
  change('  LATEST_Name  ');
  expect(button).toBeDisabled();
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 550));
  });
  replies.set('latest_name', { available: true });
  rerender(<OnboardingContent />);
  expect(button).toBeEnabled();
  replies.set('first-name', { available: false });
  rerender(<OnboardingContent />);
  expect(button).toBeEnabled();

  await act(async () => fireEvent.click(button));
  expect(complete).toHaveBeenCalledWith(
    expect.objectContaining({ username: 'latest_name' })
  );
  expect(input).toHaveValue('  LATEST_Name  ');
  expect(
    screen.getByText('Username is already taken. Choose another.')
  ).toBeInTheDocument();
  expect(button).toBeDisabled();
});
