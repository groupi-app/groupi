import { act, waitFor } from '@testing-library/react';
import { Suspense } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { NavigationWrapper } from './navigation-wrapper';

const external = vi.hoisted(() => ({
  useSession: () => ({ isPending: true }),
}));

vi.mock('@/context/global-user-context', () => ({
  useGlobalUser: () => ({
    isSessionPending: external.useSession().isPending,
    needsOnboarding: false,
  }),
}));
vi.mock('./navigation', () => ({
  Navigation: () => <nav aria-label='Main navigation' />,
}));
vi.mock('./onboarding-nav', () => ({
  OnboardingNav: () => <nav aria-label='Onboarding navigation' />,
}));

it('hydrates the server navigation after the browser session resolves ahead of its boundary', async () => {
  const { createAuthClient } = await import('better-auth/react');
  let resolveSession!: (response: Response) => void;
  const sessionResponse = new Promise<Response>(resolve => {
    resolveSession = resolve;
  });
  const fetchSession = vi.fn(() => sessionResponse);
  const auth = createAuthClient({
    baseURL: 'http://localhost',
    fetchOptions: { customFetchImpl: fetchSession },
  });
  external.useSession = auth.useSession;

  let releaseBoundary!: () => void;
  const boundary = new Promise<void>(resolve => {
    releaseBoundary = resolve;
  });
  let delayed = false;
  function DelayedNavigation() {
    if (delayed) throw boundary;
    return <NavigationWrapper items={[]} />;
  }
  function SessionStatus() {
    const { isPending } = auth.useSession();
    return <output>{isPending ? 'pending' : 'ready'}</output>;
  }
  function App() {
    return (
      <>
        <SessionStatus />
        <Suspense fallback={null}>
          <DelayedNavigation />
        </Suspense>
      </>
    );
  }

  const container = document.createElement('div');
  document.body.append(container);
  container.innerHTML = renderToString(<App />);
  expect(container.querySelector('nav')).toBeNull();
  delayed = true;
  const onRecoverableError = vi.fn();
  let root!: ReturnType<typeof hydrateRoot>;
  await act(async () => {
    root = hydrateRoot(container, <App />, { onRecoverableError });
  });
  try {
    await waitFor(() => expect(fetchSession).toHaveBeenCalled());
    await act(async () => {
      resolveSession(Response.json({ user: { id: 'synthetic-user' } }));
    });
    await waitFor(() =>
      expect(container.querySelector('output')?.textContent).toBe('ready')
    );
    expect(container.querySelector('nav')).toBeNull();
    await act(async () => {
      delayed = false;
      releaseBoundary();
    });
    expect(container.querySelector('nav')).not.toBeNull();
    expect(onRecoverableError).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
