import { render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { authClient } from '@/lib/auth-client';
import { GoogleOneTap } from './google-one-tap';

vi.mock('@/lib/auth-client', () => ({
  useSession: () => ({ data: null, isPending: false }),
  authClient: { oneTap: vi.fn() },
  signIn: { social: vi.fn() },
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it.each([
  { userAgent: 'HeadlessChrome/150.0.0', webdriver: false, calls: 0 },
  { userAgent: 'Chrome/150.0.0', webdriver: true, calls: 0 },
  { userAgent: 'Chrome/150.0.0', webdriver: false, calls: 1 },
])(
  'calls One Tap $calls times for $userAgent with webdriver=$webdriver',
  async ({ userAgent, webdriver, calls }) => {
    vi.useFakeTimers();
    vi.stubEnv('NEXT_PUBLIC_GOOGLE_CLIENT_ID', 'test-client');
    vi.stubGlobal('navigator', { userAgent, webdriver });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));

    render(<GoogleOneTap />);
    window.dispatchEvent(new Event('load'));
    await vi.runAllTimersAsync();

    expect(authClient.oneTap).toHaveBeenCalledTimes(calls);
  }
);
