import { act, waitFor } from '@testing-library/react';
import { Suspense } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

import EventLayout from '@/app/(event)/layout';

const external = vi.hoisted(() => ({
  useSession: (): { data: unknown; isPending: boolean } => ({
    data: null,
    isPending: true,
  }),
}));

vi.mock('@/lib/auth-client', () => ({
  useSession: () => external.useSession(),
}));
vi.mock('@/context/global-user-context', () => ({
  useNeedsOnboardingFromContext: () => ({ data: false }),
}));

it('hydrates the Event loading shell when a sibling resolves the session first', async () => {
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
  function DelayedEvent() {
    if (delayed) throw boundary;
    return (
      <EventLayout>
        <h1>Event overview</h1>
      </EventLayout>
    );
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
          <DelayedEvent />
        </Suspense>
      </>
    );
  }

  const container = document.createElement('div');
  document.body.append(container);
  container.innerHTML = renderToString(<App />);
  expect(container.querySelector('[role=status]')?.textContent).toContain(
    'Loading event'
  );
  expect(container.querySelector('h1')).toBeNull();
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
    expect(container.querySelector('[role=status]')?.textContent).toContain(
      'Loading event'
    );
    expect(container.querySelector('h1')).toBeNull();
    await act(async () => {
      delayed = false;
      releaseBoundary();
    });
    expect(container.querySelector('h1')?.textContent).toBe('Event overview');
    expect(onRecoverableError).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
