import { afterEach, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMutation, useQuery } from 'convex/react';
import { DelegatedConsent } from './delegated-consent';
vi.mock('@/convex/_generated/api', () => ({
  api: {
    auth: { queries: { getCurrentUser: 'current-user' } },
    delegatedApps: {
      queries: { getConsentRequest: 'request' },
      hosted: { getAppearance: 'appearance' },
      mutations: {
        approveConsent: 'approve',
        denyConsent: 'deny',
        resumeConsent: 'resume',
      },
    },
  },
}));
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});
it('shows the exact requested actions checked and disabled without granting before Allow', async () => {
  mockConsent(consentRequest());
  const approve = vi.fn().mockRejectedValue(new Error('Stop continuation'));
  vi.mocked(useMutation).mockReturnValue(approve as never);
  const user = userEvent.setup();
  render(<DelegatedConsent interactionId='i-1' />);
  const requested = screen.getByRole('group', { name: 'Requested actions' });
  expect(requested.querySelectorAll('[role=checkbox]')).toHaveLength(2);
  for (const name of ['Read your email address', 'Read events']) {
    const checkbox = screen.getByRole('checkbox', { name });
    expect(checkbox).toBeChecked();
    expect(checkbox).toBeDisabled();
    await user.click(checkbox);
    expect(checkbox).toBeChecked();
  }
  expect(approve).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Allow access' })).toBeDisabled();
  expect(screen.getByLabelText('Allow background access')).not.toBeChecked();
  await user.click(screen.getByLabelText('Dinner'));
  expect(approve).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Allow access' }));
  expect(approve).toHaveBeenCalledExactlyOnceWith({
    interactionId: 'i-1',
    actions: ['identity.email', 'events.read'],
    selector: { kind: 'selected', eventIds: ['e-1'] },
    background: false,
  });
});

it('requires explicit background consent and shows the account, app and bounds without the technical instance', async () => {
  mockConsent({
    interactionId: 'i-1',
    instance: 'https://groupi.example',
    appId: 'app-1',
    appName: 'Calendar',
    purpose: 'Show events',
    requestedScopes: ['openid', 'events.read', 'offline_access'],
    requestedActions: ['events.read'],
    canResume: false,
    forceLogin: false,
    account: { displayName: 'Alice' },
    events: [{ _id: 'e-1', title: 'Dinner' }],
    expiresAt: Date.now() + 60000,
  });
  const approve = vi.fn().mockRejectedValue(new Error('Interaction expired'));
  vi.mocked(useMutation).mockReturnValue(approve as never);
  const user = userEvent.setup();
  render(<DelegatedConsent interactionId='i-1' />);
  expect(screen.queryByText('https://groupi.example')).not.toBeInTheDocument();
  expect(screen.queryByText('Groupi instance')).not.toBeInTheDocument();
  expect(screen.getByText('Alice')).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Connect Calendar' })
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Allow background access')).not.toBeChecked();
  await user.click(screen.getByLabelText('Dinner'));
  await user.click(screen.getByRole('button', { name: 'Allow access' }));
  expect(approve).toHaveBeenCalledWith({
    interactionId: 'i-1',
    actions: ['events.read'],
    selector: { kind: 'selected', eventIds: ['e-1'] },
    background: false,
  });
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Interaction expired'
  );
});

const consentRequest = () => ({
  interactionId: 'i-1',
  instance: 'https://groupi.example',
  appId: 'app-1',
  appName: 'Calendar',
  purpose: 'Show events',
  requestedScopes: [
    'openid',
    'identity.email',
    'events.read',
    'offline_access',
  ],
  requestedActions: ['identity.email', 'events.read'],
  canResume: false,
  forceLogin: false,
  account: { displayName: 'Alice' },
  events: [{ _id: 'e-1', title: 'Dinner' }],
  expiresAt: Date.now() + 60000,
});
function mockConsent(request: ReturnType<typeof consentRequest>) {
  vi.mocked(useQuery).mockImplementation((...args) =>
    args[0] === ('current-user' as never) ? { _id: 'account-a' } : request
  );
}
it('keeps pure openid sign-in free of event selectors and submits empty event bounds', async () => {
  mockConsent({
    ...consentRequest(),
    requestedScopes: ['openid'],
    requestedActions: [],
  });
  const approve = vi.fn().mockRejectedValue(new Error('Stop continuation'));
  vi.mocked(useMutation).mockReturnValue(approve as never);
  const user = userEvent.setup();
  render(<DelegatedConsent interactionId='i-1' />);
  expect(screen.queryByText('Event access')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Allow access' }));
  expect(approve).toHaveBeenCalledWith({
    interactionId: 'i-1',
    actions: [],
    selector: { kind: 'selected', eventIds: [] },
    background: false,
  });
});
it('resets optional resource and background choices when the request changes', async () => {
  let request = consentRequest();
  vi.mocked(useQuery).mockImplementation((...args) =>
    args[0] === ('current-user' as never) ? { _id: 'account-a' } : request
  );
  const user = userEvent.setup();
  const view = render(<DelegatedConsent interactionId='i-1' />);
  await user.click(screen.getByLabelText('Dinner'));
  await user.click(screen.getByLabelText('Allow background access'));
  request = {
    ...request,
    requestedScopes: ['openid', 'identity.email'],
    requestedActions: ['identity.email'],
  };
  view.rerender(<DelegatedConsent interactionId='i-1' />);
  expect(screen.queryByText('Event access')).not.toBeInTheDocument();
  expect(
    screen.queryByLabelText('Allow background access')
  ).not.toBeInTheDocument();
  request = consentRequest();
  view.rerender(<DelegatedConsent interactionId='i-1' />);
  expect(screen.getByLabelText('Dinner')).not.toBeChecked();
  expect(screen.getByLabelText('Allow background access')).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Allow access' })).toBeDisabled();
});

it('discards choices when the authenticated account changes even if its display name is identical', async () => {
  let accountId = 'account-a';
  vi.mocked(useQuery).mockImplementation((...args) =>
    args[0] === ('current-user' as never)
      ? { _id: accountId }
      : consentRequest()
  );
  const user = userEvent.setup();
  const view = render(<DelegatedConsent interactionId='i-1' />);
  await user.click(
    screen.getByLabelText(
      'All current and future events within my current authority'
    )
  );
  await user.click(screen.getByLabelText('Allow background access'));
  accountId = 'account-b';
  view.rerender(<DelegatedConsent interactionId='i-1' />);
  expect(screen.getByLabelText('Read events')).toBeChecked();
  expect(screen.getByLabelText('Read events')).toBeDisabled();
  expect(screen.getByLabelText('Allow background access')).not.toBeChecked();
  expect(screen.getByLabelText('Dinner')).not.toBeChecked();
  expect(
    screen.getByLabelText(
      'All current and future events within my current authority'
    )
  ).not.toBeChecked();
});

it('replaces an expired open consent form with restart guidance when its deadline passes', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-01T12:00:00Z'));
  mockConsent({ ...consentRequest(), expiresAt: Date.now() + 1000 });
  const view = render(<DelegatedConsent interactionId='i-1' />);
  try {
    expect(
      screen.getByRole('button', { name: 'Allow access' })
    ).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Return to the app and start sign-in again'
    );
    expect(
      screen.queryByRole('button', { name: 'Allow access' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Deny' })
    ).not.toBeInTheDocument();
  } finally {
    view.unmount();
    vi.useRealTimers();
  }
});

it('shows one app heading and an unambiguous Groupi profile with explicit switching', () => {
  const request = {
    ...consentRequest(),
    appearance: {
      brandName: 'Reading Circle',
      senderName: 'Reading Circle',
      accent: '#991b1b',
    },
    account: {
      displayName: 'Alice',
      username: 'nightowl',
      email: 'alice@example.test',
    },
  };
  vi.mocked(useQuery).mockImplementation((...args) =>
    args[0] === ('current-user' as never) ? { _id: 'account-a' } : request
  );
  render(<DelegatedConsent interactionId='i-1' />);
  expect(screen.getAllByRole('heading')).toHaveLength(1);
  expect(
    screen.getByRole('heading', { name: 'Connect Calendar' })
  ).toBeInTheDocument();
  expect(screen.getByText('Sign-in provided by Groupi')).toBeInTheDocument();
  expect(screen.getByText('Show events')).toBeInTheDocument();
  expect(screen.queryByText('Developer app: Calendar')).not.toBeInTheDocument();
  expect(screen.queryByText('Groupi instance')).not.toBeInTheDocument();
  expect(screen.queryByText(request.instance)).not.toBeInTheDocument();
  const profile = screen.getByRole('region', { name: 'Your Groupi account' });
  expect(within(profile).getByText('Alice')).toBeInTheDocument();
  expect(within(profile).getByText('alice@example.test')).toBeInTheDocument();
  expect(screen.queryByText('@nightowl')).not.toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Choose another account' })
  ).toHaveAttribute(
    'href',
    '/sign-in?mode=add-account&redirect=%2Foauth%2Fconsent%3FinteractionId%3Di-1'
  );
});

it('discloses only the selected Group and future audience boundary for applicants', async () => {
  mockConsent({
    ...consentRequest(),
    selectedGroup: { id: 'g-community', name: 'Reading Circle' },
    requestedScopes: ['openid', 'groups.context.read'],
    requestedActions: ['groups.context.read'],
    events: [],
  } as ReturnType<typeof consentRequest>);
  const approve = vi.fn().mockRejectedValue(new Error('Stop continuation'));
  vi.mocked(useMutation).mockReturnValue(approve as never);
  const user = userEvent.setup();
  render(<DelegatedConsent interactionId='i-1' />);
  expect(screen.getByText('Reading Circle')).toBeInTheDocument();
  expect(
    screen.getByText(/Only your own community context in this Group/)
  ).toHaveTextContent(
    'current and future Events shared with this Group bound future participation permissions'
  );
  expect(
    screen.getByText(/Only your own community context in this Group/)
  ).toHaveTextContent(
    'Event access and changes require separate supported consent and current eligibility'
  );
  expect(
    screen.getByText(/Only your own community context in this Group/)
  ).toHaveTextContent(
    'No reviewer authority or unrelated Group or Event access is granted'
  );
  expect(screen.queryByText('Event access')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Allow access' }));
  expect(approve).toHaveBeenCalledWith({
    interactionId: 'i-1',
    actions: ['groups.context.read'],
    selector: { kind: 'selected-group', groupId: 'g-community' },
    background: false,
  });
});

it('consents to a selected Group write without requiring own-context read', async () => {
  mockConsent({
    ...consentRequest(),
    selectedGroup: { id: 'g-community', name: 'Reading Circle' },
    requestedScopes: ['openid', 'groups.applications.submit'],
    requestedActions: ['groups.applications.submit'],
    events: [],
  } as ReturnType<typeof consentRequest>);
  const approve = vi.fn().mockRejectedValue(new Error('Stop continuation'));
  vi.mocked(useMutation).mockReturnValue(approve as never);
  const user = userEvent.setup();
  render(<DelegatedConsent interactionId='i-1' />);
  expect(screen.queryByText('Event access')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Allow access' }));
  expect(approve).toHaveBeenCalledWith({
    interactionId: 'i-1',
    actions: ['groups.applications.submit'],
    selector: { kind: 'selected-group', groupId: 'g-community' },
    background: false,
  });
});

it('Deny cancels without granting actions or requiring resource selection', async () => {
  mockConsent(consentRequest());
  const approve = vi.fn();
  const deny = vi.fn().mockRejectedValue(new Error('Stop continuation'));
  vi.mocked(useMutation).mockImplementation(
    reference => (reference === ('approve' as never) ? approve : deny) as never
  );
  const user = userEvent.setup();
  render(<DelegatedConsent interactionId='i-1' />);
  expect(screen.getByRole('button', { name: 'Allow access' })).toBeDisabled();
  expect(deny).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Deny' }));
  expect(deny).toHaveBeenCalledExactlyOnceWith({ interactionId: 'i-1' });
  expect(approve).not.toHaveBeenCalled();
});

it('grants background and all-event access only after their separate opt-ins and Allow', async () => {
  mockConsent(consentRequest());
  const approve = vi.fn().mockRejectedValue(new Error('Stop continuation'));
  vi.mocked(useMutation).mockReturnValue(approve as never);
  const user = userEvent.setup();
  render(<DelegatedConsent interactionId='i-1' />);
  const allEvents = screen.getByLabelText(
    'All current and future events within my current authority'
  );
  const background = screen.getByLabelText('Allow background access');
  expect(allEvents).not.toBeChecked();
  expect(background).not.toBeChecked();
  await user.click(allEvents);
  await user.click(background);
  expect(approve).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Allow access' }));
  expect(approve).toHaveBeenCalledExactlyOnceWith({
    interactionId: 'i-1',
    actions: ['identity.email', 'events.read'],
    selector: { kind: 'all-current-and-future' },
    background: true,
  });
});

it.each(['Allow access', 'Deny'])(
  'keeps redirect feedback after %s consumes the request',
  async decision => {
    let request: ReturnType<typeof consentRequest> | null = {
      ...consentRequest(),
      requestedScopes: ['openid'],
      requestedActions: [],
    };
    vi.mocked(useQuery).mockImplementation((...args) =>
      args[0] === ('current-user' as never) ? { _id: 'account-a' } : request
    );
    let finish!: (result: { resumeUrl: string }) => void;
    const mutation = vi.fn(
      () =>
        new Promise<{ resumeUrl: string }>(resolve => {
          finish = resolve;
        })
    );
    vi.mocked(useMutation).mockReturnValue(mutation as never);
    const assign = vi.fn();
    const originalWindow = window;
    vi.stubGlobal(
      'window',
      new Proxy(originalWindow, {
        get(target, key) {
          return key === 'location' ? { assign } : Reflect.get(target, key);
        },
      })
    );
    try {
      const user = userEvent.setup();
      const view = render(<DelegatedConsent interactionId='i-1' />);
      await user.click(screen.getByRole('button', { name: decision }));
      request = null;
      view.rerender(<DelegatedConsent interactionId='i-1' />);
      expect(screen.getByRole('status')).toHaveTextContent('Redirecting');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Continue' })
      ).not.toBeInTheDocument();
      const resumeUrl =
        'https://groupi.example/api/auth/oauth2/authorize?verified=decision';
      await act(async () => finish({ resumeUrl }));
      expect(screen.getByRole('status')).toHaveTextContent('Redirecting');
      expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute(
        'href',
        resumeUrl
      );
      expect(assign).toHaveBeenCalledExactlyOnceWith(resumeUrl);
    } finally {
      vi.unstubAllGlobals();
    }
  }
);

it('keeps genuine invalid requests terminal without inventing a continuation', () => {
  vi.mocked(useQuery).mockImplementation((...args) =>
    args[0] === ('current-user' as never) ? { _id: 'account-a' } : null
  );
  render(<DelegatedConsent interactionId='i-1' />);
  expect(screen.getByRole('alert')).toHaveTextContent('unavailable or expired');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Continue' })
  ).not.toBeInTheDocument();
});

it('does not offer an untrusted mutation continuation', async () => {
  mockConsent({
    ...consentRequest(),
    requestedActions: [],
    requestedScopes: ['openid'],
  });
  const approve = vi
    .fn()
    .mockResolvedValue({ resumeUrl: 'https://untrusted.example/callback' });
  vi.mocked(useMutation).mockReturnValue(approve as never);
  const user = userEvent.setup();
  render(<DelegatedConsent interactionId='i-1' />);
  await user.click(screen.getByRole('button', { name: 'Allow access' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'does not match this instance'
  );
  expect(
    screen.queryByRole('link', { name: 'Continue' })
  ).not.toBeInTheDocument();
});

it('does not leave redirect feedback or a guessed fallback after a failed decision', async () => {
  let request: ReturnType<typeof consentRequest> | null = {
    ...consentRequest(),
    requestedActions: [],
    requestedScopes: ['openid'],
  };
  vi.mocked(useQuery).mockImplementation((...args) =>
    args[0] === ('current-user' as never) ? { _id: 'account-a' } : request
  );
  let fail!: (error: Error) => void;
  const approve = vi.fn(
    () =>
      new Promise<never>((_resolve, reject) => {
        fail = reject;
      })
  );
  vi.mocked(useMutation).mockReturnValue(approve as never);
  const user = userEvent.setup();
  const view = render(<DelegatedConsent interactionId='i-1' />);
  await user.click(screen.getByRole('button', { name: 'Allow access' }));
  request = null;
  view.rerender(<DelegatedConsent interactionId='i-1' />);
  await act(async () => fail(new Error('Interaction expired')));
  expect(screen.getByRole('alert')).toHaveTextContent('unavailable or expired');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Continue' })
  ).not.toBeInTheDocument();
});

it.each(['account', 'interaction'])(
  'ignores a late decision after the %s changes',
  async changed => {
    let accountId = 'account-a';
    vi.mocked(useQuery).mockImplementation((...args) =>
      args[0] === ('current-user' as never)
        ? { _id: accountId }
        : {
            ...consentRequest(),
            requestedActions: [],
            requestedScopes: ['openid'],
          }
    );
    let finish!: (result: { resumeUrl: string }) => void;
    const approve = vi.fn(
      () =>
        new Promise<{ resumeUrl: string }>(resolve => {
          finish = resolve;
        })
    );
    vi.mocked(useMutation).mockReturnValue(approve as never);
    const assign = vi.fn();
    const originalWindow = window;
    vi.stubGlobal(
      'window',
      new Proxy(originalWindow, {
        get(target, key) {
          return key === 'location' ? { assign } : Reflect.get(target, key);
        },
      })
    );
    try {
      const user = userEvent.setup();
      const view = render(<DelegatedConsent interactionId='i-1' />);
      await user.click(screen.getByRole('button', { name: 'Allow access' }));
      if (changed === 'account') accountId = 'account-b';
      view.rerender(
        <DelegatedConsent
          interactionId={changed === 'interaction' ? 'i-2' : 'i-1'}
        />
      );
      await act(async () =>
        finish({
          resumeUrl:
            'https://groupi.example/api/auth/oauth2/authorize?verified=old',
        })
      );
      expect(assign).not.toHaveBeenCalled();
      expect(
        screen.queryByRole('link', { name: 'Continue' })
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Allow access' })
      ).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  }
);

it('uses the handle as the single account identifier when email is unavailable', () => {
  const request = {
    ...consentRequest(),
    account: { displayName: 'Alice Smith', username: 'nightowl' },
  };
  vi.mocked(useQuery).mockImplementation((...args) =>
    args[0] === ('current-user' as never) ? { _id: 'account-a' } : request
  );
  render(<DelegatedConsent interactionId='i-1' />);
  const profile = screen.getByRole('region', { name: 'Your Groupi account' });
  expect(within(profile).getByText('Alice Smith')).toBeInTheDocument();
  expect(within(profile).getByText('@nightowl')).toBeInTheDocument();
  expect(within(profile).getByText('AS')).toBeInTheDocument();
});

it('keeps the account-switch return route encoded for the exact interaction', () => {
  mockConsent(consentRequest());
  const interactionId = 'request/with ?&=characters';
  render(<DelegatedConsent interactionId={interactionId} />);
  const link = screen.getByRole('link', { name: 'Choose another account' });
  const signIn = new URL(link.getAttribute('href')!, 'https://groupi.example');
  expect(signIn.pathname).toBe('/sign-in');
  expect(signIn.searchParams.get('mode')).toBe('add-account');
  const consent = new URL(signIn.searchParams.get('redirect')!, signIn.origin);
  expect(consent.pathname).toBe('/oauth/consent');
  expect(consent.searchParams.get('interactionId')).toBe(interactionId);
});

function mockNavigation() {
  const assign = vi.fn();
  const originalWindow = window;
  vi.stubGlobal(
    'window',
    new Proxy(originalWindow, {
      get(target, key) {
        return key === 'location' ? { assign } : Reflect.get(target, key);
      },
    })
  );
  return assign;
}

function mockResume(result: { resumeUrl: string } | null | Error) {
  const resume =
    result instanceof Error
      ? vi.fn().mockRejectedValue(result)
      : vi.fn().mockResolvedValue(result);
  const approve = vi
    .fn()
    .mockRejectedValue(new Error('Stop manual continuation'));
  const deny = vi.fn();
  vi.mocked(useMutation).mockImplementation(reference => {
    if (reference === ('resume' as never)) return resume as never;
    if (reference === ('approve' as never)) return approve as never;
    return deny as never;
  });
  return { resume, approve, deny };
}

it('returns through saved consent once under StrictMode without requiring another Allow decision', async () => {
  mockConsent({ ...consentRequest(), canResume: true });
  const resumeUrl =
    'https://groupi.example/oauth/interaction/i-1?approval=fresh';
  const { resume, approve, deny } = mockResume({ resumeUrl });
  const assign = mockNavigation();
  render(
    <StrictMode>
      <DelegatedConsent interactionId='i-1' />
    </StrictMode>
  );
  await waitFor(() =>
    expect(assign).toHaveBeenCalledExactlyOnceWith(resumeUrl)
  );
  expect(resume).toHaveBeenCalledExactlyOnceWith({ interactionId: 'i-1' });
  expect(approve).not.toHaveBeenCalled();
  expect(deny).not.toHaveBeenCalled();
  expect(
    screen.queryByRole('button', { name: 'Allow access' })
  ).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute(
    'href',
    resumeUrl
  );
});

it('does not resume a first-time connection before its explicit Allow decision', async () => {
  mockConsent({
    ...consentRequest(),
    requestedScopes: ['openid'],
    requestedActions: [],
  });
  const { resume, approve, deny } = mockResume(null);
  const user = userEvent.setup();
  render(<DelegatedConsent interactionId='i-1' />);
  expect(resume).not.toHaveBeenCalled();
  expect(approve).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Allow access' }));
  expect(approve).toHaveBeenCalledExactlyOnceWith({
    interactionId: 'i-1',
    actions: [],
    selector: { kind: 'selected', eventIds: [] },
    background: false,
  });
  expect(resume).not.toHaveBeenCalled();
  expect(deny).not.toHaveBeenCalled();
});

it('keeps forced account selection explicit even when saved consent exists', async () => {
  mockConsent({
    ...consentRequest(),
    canResume: true,
    forceLogin: true,
    requestedScopes: ['openid'],
    requestedActions: [],
  });
  const { resume, approve } = mockResume(null);
  const user = userEvent.setup();
  render(<DelegatedConsent interactionId='i-1' />);
  expect(
    screen.getByRole('heading', { name: 'Choose your Groupi account' })
  ).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Choose another account' })
  ).toHaveAttribute(
    'href',
    '/sign-in?mode=add-account&redirect=%2Foauth%2Fconsent%3FinteractionId%3Di-1'
  );
  expect(
    screen.queryByRole('button', { name: 'Allow access' })
  ).not.toBeInTheDocument();
  expect(resume).not.toHaveBeenCalled();
  expect(approve).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole('button', { name: 'Continue with this account' })
  );
  expect(
    screen.getByRole('button', { name: 'Allow access' })
  ).toBeInTheDocument();
  expect(resume).not.toHaveBeenCalled();
  expect(approve).not.toHaveBeenCalled();
});

it('returns to manual consent if saved access disappears before continuation', async () => {
  mockConsent({ ...consentRequest(), canResume: true });
  const { resume, approve } = mockResume(null);
  render(<DelegatedConsent interactionId='i-1' />);
  expect(
    await screen.findByRole('button', { name: 'Allow access' })
  ).toBeInTheDocument();
  expect(resume).toHaveBeenCalledExactlyOnceWith({ interactionId: 'i-1' });
  expect(approve).not.toHaveBeenCalled();
});

it('offers explicit access review if restoring saved consent fails', async () => {
  mockConsent({ ...consentRequest(), canResume: true });
  const { resume, approve } = mockResume(new Error('Connection unavailable'));
  const user = userEvent.setup();
  render(<DelegatedConsent interactionId='i-1' />);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Connection unavailable'
  );
  await user.click(screen.getByRole('button', { name: 'Review access' }));
  expect(
    screen.getByRole('button', { name: 'Allow access' })
  ).toBeInTheDocument();
  expect(resume).toHaveBeenCalledTimes(1);
  expect(approve).not.toHaveBeenCalled();
});

it('rejects an unexpected origin when restoring saved access', async () => {
  mockConsent({ ...consentRequest(), canResume: true });
  mockResume({ resumeUrl: 'https://untrusted.example/oauth/interaction/i-1' });
  const assign = mockNavigation();
  render(<DelegatedConsent interactionId='i-1' />);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'does not match this instance'
  );
  expect(assign).not.toHaveBeenCalled();
  expect(
    screen.queryByRole('link', { name: 'Continue' })
  ).not.toBeInTheDocument();
});
