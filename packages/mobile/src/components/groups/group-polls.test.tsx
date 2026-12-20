import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { act, createElement, type ReactNode } from 'react';
import { setToastAdapter } from '@groupi/shared/platform';
import { getFunctionName } from 'convex/server';
import { ConvexError } from 'convex/values';
import { beforeEach, expect, it, vi } from 'vitest';
const require = createRequire(import.meta.url);
interface NativeNode {
  type: unknown;
  props: Record<string, unknown>;
}
interface Mounted {
  root: { findAll: (test: (node: NativeNode) => boolean) => NativeNode[] };
  update: (element: ReactNode) => void;
  unmount: () => void;
}
const renderer = require(
  require.resolve('react-test-renderer', {
    paths: [
      dirname(require.resolve('@testing-library/react-native/package.json')),
    ],
  })
) as { create: (element: ReactNode) => Mounted };
const network = vi.hoisted(() => ({
  mode: 'SINGLE',
  selections: [] as string[],
  revision: 0,
  version: 3,
  authenticated: true,
  setConvexAuthenticated: (_authenticated: boolean) => {},
  visibility: 'MANAGERS' as 'MANAGERS' | 'MEMBERS',
  member: true,
  manager: true,
  moderator: false,
  targetRole: 'MEMBER',
  banState: 'populated',
  enabledQuestionnaire: true,
  formEditable: true,
  answers: {} as Record<string, string | number | boolean | string[]>,
  saved: false,
  requiredOnboarding: false,
  formVersion: 3,
  enabled: true,
  available: true,
  status: 'PENDING',
  ownInvite: true,
  mutation: vi.fn(),
  watches: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  subscribers: new Set<() => void>(),
}));
vi.mock('../ui/action-menu', () => ({
  useActionMenu: () => ({ showActionMenu: vi.fn() }),
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.unmock('react');
vi.unmock('convex/react');
vi.unmock('convex/_generated/api');
vi.unmock('@groupi/shared/hooks');
vi.unmock('@convex-dev/better-auth/react');
vi.unmock('../../providers/convex-provider');
vi.unmock('../../context/global-user-context');
vi.mock('uniwind', () => ({
  withUniwind: (component: unknown) => component,
  useCSSVariable: () => 'transparent',
}));
vi.mock('./group-application-review-screen', () => ({
  GroupApplicationReviewScreen: 'GroupApplicationReviewScreen',
}));
vi.mock('expo-router', () => ({
  router: {
    push: network.push,
    replace: network.replace,
    back: vi.fn(),
    canGoBack: () => true,
  },
  useLocalSearchParams: () => ({ groupId: 'group-123', toolId: 'tool-123' }),
}));
const session = { user: { id: 'user-123' }, session: { id: 'session-123' } };
const profile = { user: session.user, person: { _id: 'person-123' } };
function authSession() {
  return { data: network.authenticated ? session : null, isPending: false };
}
vi.mock('../../lib/auth-client', () => ({
  useSession: authSession,
  authClient: {
    useSession: authSession,
    convex: { token: async () => ({ data: { token: 'test-token' } }) },
  },
}));
vi.mock('../../lib/convex', () => ({
  convex: {
    watchQuery: (
      query: Parameters<typeof getFunctionName>[0],
      args: Record<string, unknown>
    ) => {
      const name = getFunctionName(query);
      network.watches(name, args);
      return {
        localQueryResult: () => result(name, args),
        onUpdate: (listener: () => void) => {
          network.subscribers.add(listener);
          return () => network.subscribers.delete(listener);
        },
        journal: () => undefined,
      };
    },
    mutation: (
      reference: Parameters<typeof getFunctionName>[0],
      args: unknown
    ) => network.mutation(getFunctionName(reference), args),
    setAuth: (_fetch: unknown, onChange: (authenticated: boolean) => void) => {
      network.setConvexAuthenticated = onChange;
      onChange(true);
    },
    clearAuth: vi.fn(),
  },
}));

function result(name: string, _args: Record<string, unknown>) {
  if (name === 'groups/queries:getGroup')
    return {
      _id: 'group-123',
      canManageMembers: network.manager,
      canManageRoles: network.manager,
      joiningQuestionnaire: {
        canAccessMemberContent: !network.requiredOnboarding,
      },
    };
  if (name === 'groupTools/queries:getPollPolicy')
    return {
      enabled: network.enabled,
      creation: 'MANAGERS',
      canConfigure: network.manager,
    };
  if (
    name === 'groupPolls/queries:getPoll' ||
    name === 'groupPolls/queries:getPollForManagement'
  )
    return {
      _id: 'tool-123',
      groupId: 'group-123',
      title: 'Topic choice',
      version: network.version,
      semanticVersion: 1,
      mode: network.mode,
      options: [
        { id: 'book', label: 'Books' },
        { id: 'film', label: 'Films' },
      ],
      selections: network.selections,
      savedOptions: [],
      savedVersion: network.saved ? 1 : null,
      voteRevision: network.revision,
      canManage: network.manager,
      canReview: network.manager,
      resultsVisibility: network.visibility,
    };
  if (name === 'groupPolls/queries:listPolls')
    return {
      page: [{ _id: 'tool-123', title: 'Topic choice' }],
      isDone: true,
      continueCursor: '',
    };
  if (
    name === 'groupPolls/queries:getOwnHistory' ||
    name === 'groupPolls/queries:listResults'
  )
    return {
      page: [
        {
          _id: 'vote-123',
          personId: 'person-123',
          mode: 'SINGLE',
          options: [{ id: 'old', label: 'Original option' }],
          selections: ['old'],
          version: 1,
          revision: 2,
          updatedAt: 1,
          isCurrent: false,
          removed: false,
        },
      ],
      isDone: false,
      continueCursor: 'next',
      voteRevision: network.revision,
    };
  if (name === 'auth/queries:getCurrentUserAndPerson') return profile;
  if (name === 'users/queries:checkNeedsOnboarding') return false;
  return undefined;
}
import { InlineGroupPollVote } from './group-polls';
import type { Id } from 'convex/_generated/dataModel';
import { ConvexClientProvider } from '../../providers/convex-provider';
import { GlobalUserProvider } from '../../context/global-user-context';
import PollScreen, {
  ErrorBoundary as PollError,
} from '../../../app/groups/[groupId]/polls/[toolId]';
import HistoryScreen, {
  ErrorBoundary as HistoryError,
} from '../../../app/groups/[groupId]/polls/[toolId]/history';
import ResultsScreen, {
  ErrorBoundary as ResultsError,
} from '../../../app/groups/[groupId]/polls/[toolId]/results';
import CreateScreen, {
  ErrorBoundary as CreateError,
} from '../../../app/groups/[groupId]/polls/create';
import ContentScreen, {
  ErrorBoundary as ContentError,
} from '../../../app/groups/[groupId]/settings/content';
import ManageScreen, {
  ErrorBoundary as ManageError,
} from '../../../app/groups/[groupId]/polls/[toolId]/manage';
function screen(component: () => ReactNode) {
  return createElement(
    ConvexClientProvider,
    null,
    createElement(GlobalUserProvider, null, createElement(component))
  );
}
function control(mounted: Mounted, label: string, type = 'Pressable') {
  return mounted.root.findAll(
    node => node.type === type && node.props.accessibilityLabel === label
  )[0];
}
async function mount(component: () => ReactNode) {
  let mounted: Mounted;
  await act(async () => {
    mounted = renderer.create(screen(component));
  });
  return mounted!;
}
async function press(mounted: Mounted, label: string) {
  await act(async () => {
    await (control(mounted, label).props.onPress as () => unknown)();
  });
}

beforeEach(() => {
  network.mode = 'SINGLE';
  network.visibility = 'MANAGERS';
  network.selections = [];
  network.revision = 0;
  network.version = 3;
  network.saved = false;
  network.manager = true;
  network.requiredOnboarding = false;
  network.enabled = true;
  network.mutation.mockReset();
  network.mutation.mockResolvedValue({ revision: 1 });
  network.watches.mockClear();
  setToastAdapter({
    show: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  });
});
it('submits single stable choice through native production radio and actual provider', async () => {
  const m = await mount(PollScreen);
  expect(control(m, 'Vote Books').props.role).toBe('radio');
  await press(m, 'Vote Books');
  await press(m, 'Vote Films');
  expect(control(m, 'Save poll votes')).toBeUndefined();
  expect(network.mutation).toHaveBeenCalledWith(
    'groupPolls/mutations:submitVote',
    {
      toolId: 'tool-123',
      version: 3,
      expectedRevision: 1,
      selections: ['film'],
    }
  );
  await act(async () => m.unmount());
});
it('supports native checkbox multi selection', async () => {
  network.mode = 'MULTIPLE';
  const m = await mount(PollScreen);
  await press(m, 'Vote Books');
  await press(m, 'Vote Films');
  expect(control(m, 'Save poll votes')).toBeUndefined();
  expect(control(m, 'Vote Books').props.accessibilityRole).toBe('checkbox');
  expect(network.mutation).toHaveBeenCalledWith(
    'groupPolls/mutations:submitVote',
    expect.objectContaining({ selections: ['book', 'film'] })
  );
  await act(async () => m.unmount());
});
it.each(['same', 'signed out', 'replaced'])(
  'drains the latest vote after navigation only for the original session (%s)',
  async state => {
    let finish!: (result: { revision: number }) => void;
    network.mutation.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    const m = await mount(PollScreen);
    await press(m, 'Vote Books');
    await press(m, 'Vote Films');
    expect(network.mutation).toHaveBeenCalledTimes(1);
    network.authenticated = state !== 'signed out';
    if (state === 'replaced') session.session.id = 'another-session';
    await act(async () => m.update(screen(() => null)));
    await act(async () => finish({ revision: 1 }));
    await act(async () => m.unmount());
    network.authenticated = true;
    session.session.id = 'session-123';
    expect(network.mutation).toHaveBeenCalledTimes(state === 'same' ? 2 : 1);
    if (state === 'same') {
      expect(network.mutation).toHaveBeenLastCalledWith(
        'groupPolls/mutations:submitVote',
        {
          toolId: 'tool-123',
          version: 3,
          expectedRevision: 1,
          selections: ['film'],
        }
      );
    }
  }
);
it('serializes a delayed vote and retries with the original revision before saving the latest choices', async () => {
  network.mode = 'MULTIPLE';
  let rejectVote!: (error: Error) => void;
  network.mutation.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectVote = reject;
      })
  );
  const m = await mount(PollScreen);
  await press(m, 'Vote Books');
  await press(m, 'Vote Films');
  expect(network.mutation).toHaveBeenCalledTimes(1);
  await act(async () => rejectVote(new Error('Offline')));
  network.mutation
    .mockResolvedValueOnce({ revision: 1 })
    .mockResolvedValueOnce({ revision: 2 });
  await press(m, 'Retry vote');
  expect(network.mutation.mock.calls.map(([, args]) => args)).toEqual([
    {
      toolId: 'tool-123',
      version: 3,
      expectedRevision: 0,
      selections: ['book'],
    },
    {
      toolId: 'tool-123',
      version: 3,
      expectedRevision: 0,
      selections: ['book'],
    },
    {
      toolId: 'tool-123',
      version: 3,
      expectedRevision: 1,
      selections: ['book', 'film'],
    },
  ]);
  await act(async () => m.unmount());
});
it('restores a failed vote after returning to the poll and shares it with an inline card', async () => {
  let rejectVote!: (error: Error) => void;
  network.mutation.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectVote = reject;
      })
  );
  const m = await mount(PollScreen);
  await press(m, 'Vote Books');
  await act(async () => m.update(screen(() => null)));
  await act(async () => rejectVote(new Error('Offline')));

  function BothPollViews() {
    return [
      createElement(PollScreen, { key: 'route' }),
      createElement(InlineGroupPollVote, {
        key: 'card',
        groupId: 'group-123' as Id<'groups'>,
        toolId: 'tool-123' as Id<'groupTools'>,
      }),
    ];
  }
  await act(async () => m.update(screen(BothPollViews)));
  const options = (label: string) =>
    m.root.findAll(
      n => n.type === 'Pressable' && n.props.accessibilityLabel === label
    );
  expect(options('Retry vote')).toHaveLength(2);
  expect(options('Vote Books').map(n => n.props.accessibilityState)).toEqual([
    expect.objectContaining({ checked: true }),
    expect.objectContaining({ checked: true }),
  ]);

  await act(async () => {
    (options('Vote Films')[1].props.onPress as () => void)();
  });
  expect(network.mutation).toHaveBeenCalledTimes(1);
  network.mutation
    .mockResolvedValueOnce({ revision: 1 })
    .mockResolvedValueOnce({ revision: 2 });
  await press(m, 'Retry vote');
  expect(network.mutation.mock.calls.map(([, args]) => args)).toEqual([
    {
      toolId: 'tool-123',
      version: 3,
      expectedRevision: 0,
      selections: ['book'],
    },
    {
      toolId: 'tool-123',
      version: 3,
      expectedRevision: 0,
      selections: ['book'],
    },
    {
      toolId: 'tool-123',
      version: 3,
      expectedRevision: 1,
      selections: ['film'],
    },
  ]);
  await act(async () => m.update(screen(PollScreen)));
  expect(control(m, 'Vote Films').props.accessibilityState).toMatchObject({
    checked: true,
  });
  expect(control(m, 'Retry vote')).toBeUndefined();
  await act(async () => m.unmount());
});

it('starts clean when another authenticated session opens the same poll', async () => {
  network.mutation.mockRejectedValueOnce(new Error('Offline'));
  const m = await mount(PollScreen);
  await press(m, 'Vote Books');
  expect(control(m, 'Retry vote')).toBeDefined();
  try {
    session.session.id = 'replacement-session';
    await act(async () => m.update(screen(PollScreen)));
    expect(control(m, 'Retry vote')).toBeUndefined();
    expect(control(m, 'Vote Books').props.accessibilityState).toMatchObject({
      checked: false,
    });
    await press(m, 'Vote Films');
    expect(network.mutation).toHaveBeenLastCalledWith(
      'groupPolls/mutations:submitVote',
      {
        toolId: 'tool-123',
        version: 3,
        expectedRevision: 0,
        selections: ['film'],
      }
    );
  } finally {
    await act(async () => m.unmount());
    session.session.id = 'session-123';
  }
});

it('serializes confirmed removal of the sole optimistic choice after submission', async () => {
  network.mode = 'MULTIPLE';
  let finish!: (value: { revision: number }) => void;
  network.mutation.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  const m = await mount(PollScreen);
  await press(m, 'Vote Books');
  expect(control(m, 'Vote Books').props.disabled).toBe(false);
  await press(m, 'Vote Books');
  const { Alert } = await import('react-native');
  const buttons = vi.mocked(Alert.alert).mock.calls.at(-1)![2]!;
  expect(network.mutation).toHaveBeenCalledTimes(1);
  await act(async () => {
    buttons[1].onPress?.();
  });
  expect(control(m, 'Vote Books').props.accessibilityState).toMatchObject({
    checked: false,
  });
  expect(network.mutation).toHaveBeenCalledTimes(1);
  await act(async () => m.update(screen(() => null)));
  await act(async () => finish({ revision: 1 }));
  expect(network.mutation).toHaveBeenLastCalledWith(
    'groupPolls/mutations:removeVote',
    { toolId: 'tool-123', expectedRevision: 1 }
  );
  await act(async () => m.update(screen(PollScreen)));
  expect(control(m, 'Vote Books').props.accessibilityState).toMatchObject({
    checked: false,
  });
  await act(async () => m.unmount());
});

it.each(['another choice', 'confirmed removal'])(
  'uses the optimistic edit revision when a newer server vote arrives before %s',
  async action => {
    network.mode = 'MULTIPLE';
    let finish!: (value: { revision: number }) => void;
    network.mutation
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            finish = resolve;
          })
      )
      .mockRejectedValueOnce(new ConvexError({ code: 'CONFLICT' }));
    const m = await mount(PollScreen);
    await press(m, 'Vote Books');
    await act(async () => {
      network.revision = 2;
      network.selections = ['film'];
      network.subscribers.forEach(listener => listener());
    });
    expect(control(m, 'Vote Books').props.accessibilityState).toMatchObject({
      checked: true,
    });
    expect(control(m, 'Vote Films').props.accessibilityState).toMatchObject({
      checked: false,
    });
    if (action === 'another choice') {
      await press(m, 'Vote Films');
    } else {
      await press(m, 'Vote Books');
      const { Alert } = await import('react-native');
      await act(async () => {
        vi.mocked(Alert.alert).mock.calls.at(-1)![2]![1].onPress?.();
      });
    }
    await act(async () => finish({ revision: 1 }));
    expect(network.mutation).toHaveBeenLastCalledWith(
      action === 'another choice'
        ? 'groupPolls/mutations:submitVote'
        : 'groupPolls/mutations:removeVote',
      expect.objectContaining({ expectedRevision: 1 })
    );
    expect(control(m, 'Vote Films').props.accessibilityState).toMatchObject({
      checked: true,
    });
    await act(async () => m.unmount());
  }
);

it.each(['receipt', 'failure'])(
  'preserves a queued choice through same-session Convex reconnect after a %s',
  async result => {
    let complete!: () => void;
    network.mutation.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          complete = () =>
            result === 'receipt'
              ? resolve({ revision: 1 })
              : reject(new Error('Offline'));
        })
    );
    const m = await mount(PollScreen);
    await press(m, 'Vote Books');
    await press(m, 'Vote Films');
    await act(async () => network.setConvexAuthenticated(false));
    expect(control(m, 'Vote Books')).toBeUndefined();
    await act(async () => complete());
    expect(network.mutation).toHaveBeenCalledTimes(1);
    network.mutation
      .mockResolvedValueOnce({ revision: 1 })
      .mockResolvedValueOnce({ revision: 2 });
    await act(async () => network.setConvexAuthenticated(true));
    if (result === 'failure') {
      expect(network.mutation).toHaveBeenCalledTimes(1);
      await press(m, 'Retry vote');
      expect(network.mutation.mock.calls[1]).toEqual(
        network.mutation.mock.calls[0]
      );
    }
    expect(network.mutation).toHaveBeenLastCalledWith(
      'groupPolls/mutations:submitVote',
      {
        toolId: 'tool-123',
        version: 3,
        expectedRevision: 1,
        selections: ['film'],
      }
    );
    expect(control(m, 'Vote Films').props.accessibilityState).toMatchObject({
      checked: true,
    });
    await act(async () => m.unmount());
  }
);

it('drops a queued write when a newer configuration is observed', async () => {
  let finish!: (value: { revision: number }) => void;
  network.mutation.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  const m = await mount(PollScreen);
  await press(m, 'Vote Books');
  await press(m, 'Vote Films');
  await act(async () => {
    network.version = 4;
    network.subscribers.forEach(listener => listener());
  });
  await act(async () => finish({ revision: 1 }));
  expect(network.mutation).toHaveBeenCalledTimes(1);
  expect(control(m, 'Vote Films').props.accessibilityState).toMatchObject({
    checked: false,
  });
  await act(async () => m.unmount());
});

it('shows refreshed server choices after a vote conflict and requires a new choice', async () => {
  network.mutation.mockRejectedValueOnce(
    new ConvexError({
      code: 'CONFLICT',
      message: 'Your vote changed. Reload before editing.',
    })
  );
  const m = await mount(PollScreen);
  await press(m, 'Vote Books');
  expect(control(m, 'Retry vote')).toBeUndefined();

  await act(async () => {
    network.revision = 4;
    network.selections = ['film'];
    network.subscribers.forEach(listener => listener());
  });
  expect(control(m, 'Vote Films').props.accessibilityState).toMatchObject({
    checked: true,
  });
  expect(network.mutation).toHaveBeenCalledTimes(1);

  await press(m, 'Vote Books');
  expect(network.mutation).toHaveBeenLastCalledWith(
    'groupPolls/mutations:submitVote',
    expect.objectContaining({ expectedRevision: 4, selections: ['book'] })
  );
  await act(async () => m.unmount());
});
it('required onboarding hides poll controls and skips protected query for managers', async () => {
  network.requiredOnboarding = true;
  const m = await mount(PollScreen);
  expect(control(m, 'Vote Books')).toBeUndefined();
  expect(network.watches.mock.calls.map(([n]) => n)).not.toContain(
    'groupPolls/queries:getPoll'
  );
  await act(async () => m.unmount());
});
it.each([true, false])(
  'Content shows direct manager access for available and preserved polls (enabled: %s)',
  async enabled => {
    network.enabled = enabled;
    const m = await mount(ContentScreen);
    expect(Boolean(control(m, 'Open poll Topic choice'))).toBe(enabled);
    expect(Boolean(control(m, 'Create poll'))).toBe(enabled);
    await press(m, 'Manage poll Topic choice');
    expect(network.push).toHaveBeenCalledWith(
      '/groups/group-123/polls/tool-123/manage'
    );
    await act(async () => m.unmount());
  }
);
it('disabled management still configures stable options without visibility changes', async () => {
  network.enabled = false;
  const m = await mount(ManageScreen);
  expect(control(m, 'Option 1 stable ID', 'TextInput')).toBeDefined();
  expect(control(m, 'Poll results MEMBERS')).toBeUndefined();
  await press(m, 'Save poll');
  expect(network.mutation).toHaveBeenCalledWith(
    'groupPolls/mutations:configurePoll',
    expect.objectContaining({ toolId: 'tool-123', version: 3, mode: 'SINGLE' })
  );
  await act(async () => m.unmount());
});
it('creates a poll directly from editable choices without templates', async () => {
  const m = await mount(CreateScreen);
  expect(control(m, 'Use poll template Topics')).toBeUndefined();
  await press(m, 'Save poll');
  expect(network.mutation).toHaveBeenCalledWith(
    'groupPolls/mutations:createPoll',
    expect.objectContaining({
      mode: 'SINGLE',
      options: expect.arrayContaining([{ id: 'yes', label: 'Yes' }]),
    })
  );
  await act(async () => m.unmount());
});
it('history after access loss uses only private snapshot query and paging', async () => {
  network.requiredOnboarding = true;
  const m = await mount(HistoryScreen);
  expect(
    m.root.findAll(n => n.type === 'Text').map(n => n.props.children)
  ).toContain('Original option');
  expect(network.watches.mock.calls.map(([n]) => n)).not.toContain(
    'groupPolls/queries:getPoll'
  );
  await act(async () => m.unmount());
});
it('results distinguish historical votes without fabricating a Group total', async () => {
  const m = await mount(ResultsScreen);
  expect(
    m.root.findAll(n => n.type === 'Text').map(n => n.props.children)
  ).toContain('Historical vote: no longer counts under the current rule');
  await act(async () => m.unmount());
});
it('removes retained history under access loss using server revision with explicit confirmation', async () => {
  network.requiredOnboarding = true;
  network.revision = 7;
  const m = await mount(HistoryScreen);
  await press(m, 'Remove my saved poll history');
  const { Alert } = await import('react-native');
  const buttons = vi.mocked(Alert.alert).mock.calls.at(-1)![2]!;
  await act(async () => {
    await buttons[1].onPress?.();
  });
  expect(network.mutation).toHaveBeenCalledWith(
    'groupPolls/mutations:removeVote',
    { toolId: 'tool-123', expectedRevision: 7 }
  );
  await act(async () => m.unmount());
});
it('current onboarding revocation reactively removes native voting and protected subscription', async () => {
  const m = await mount(PollScreen);
  expect(control(m, 'Vote Books')).toBeDefined();
  await act(async () => {
    network.requiredOnboarding = true;
    network.subscribers.forEach(f => f());
  });
  expect(control(m, 'Vote Books')).toBeUndefined();
  expect(control(m, 'My poll vote history')).toBeUndefined();
  await act(async () => m.unmount());
});
it('native moderation confirms and sends the exact latest result revision', async () => {
  const m = await mount(ResultsScreen);
  await press(m, 'Remove poll result vote-123');
  const { Alert } = await import('react-native');
  const buttons = vi.mocked(Alert.alert).mock.calls.at(-1)![2]!;
  await act(async () => {
    await buttons[1].onPress?.();
  });
  expect(network.mutation).toHaveBeenCalledWith(
    'groupPolls/mutations:removeResult',
    { voteId: 'vote-123', expectedRevision: 2 }
  );
  await act(async () => m.unmount());
});
it('failed removal retains history and retries only after explicit current-revision confirmation', async () => {
  network.revision = 7;
  network.mutation.mockRejectedValueOnce(new Error('Vote changed'));
  const m = await mount(HistoryScreen);
  const { Alert } = await import('react-native');
  await press(m, 'Remove my saved poll history');
  await act(async () => {
    vi.mocked(Alert.alert).mock.calls.at(-1)![2]![1].onPress?.();
  });
  expect(network.mutation).toHaveBeenCalledTimes(1);
  expect(
    m.root.findAll(n => n.type === 'Text').map(n => n.props.children)
  ).toContain('Vote changed');
  await act(async () => {
    network.revision = 8;
    network.subscribers.forEach(f => f());
  });
  await press(m, 'Remove my saved poll history');
  await act(async () => {
    vi.mocked(Alert.alert).mock.calls.at(-1)![2]![1].onPress?.();
  });
  expect(network.mutation).toHaveBeenLastCalledWith(
    'groupPolls/mutations:removeVote',
    { toolId: 'tool-123', expectedRevision: 8 }
  );
  await act(async () => m.unmount());
});

it.each(['MANAGERS', 'MEMBERS'] as const)(
  'discloses %s vote visibility before saving',
  async visibility => {
    network.visibility = visibility;
    const m = await mount(PollScreen);
    const text = m.root
      .findAll(n => n.type === 'Text')
      .map(n => n.props.children)
      .filter(value => typeof value === 'string')
      .join(' ');
    expect(text).toContain(
      visibility === 'MANAGERS'
        ? 'Your vote is visible to you and eligible managers.'
        : 'Your vote is visible to eligible members.'
    );
    expect(network.mutation).not.toHaveBeenCalled();
    await act(async () => m.unmount());
  }
);

it.each([
  ['poll', PollError],
  ['history', HistoryError],
  ['results', ResultsError],
  ['create', CreateError],
  ['manage', ManageError],
] as const)(
  'native %s route boundary retains current retry, policy and private-history recovery',
  async (_route, Boundary) => {
    const retry = vi.fn(async () => {});
    const m = await mount(() =>
      createElement(Boundary, {
        error: new Error('Current poll access denied'),
        retry,
      })
    );
    expect(
      m.root
        .findAll(
          n => n.type === 'Text' && n.props.accessibilityRole === 'alert'
        )
        .map(n => n.props.children)
    ).toContain('Current poll access denied');
    const retryControl = m.root.findAll(
      n => n.type === 'Pressable' && n.props.onPress === retry
    )[0];
    await act(async () => {
      await (retryControl.props.onPress as () => Promise<void>)();
    });
    expect(retry).toHaveBeenCalledOnce();
    await press(m, 'Polls and owner policy');
    expect(network.push).toHaveBeenLastCalledWith('/groups/group-123/polls');
    await press(m, 'My retained vote history');
    expect(network.push).toHaveBeenLastCalledWith(
      '/groups/group-123/polls/tool-123/history'
    );
    expect(network.mutation).not.toHaveBeenCalled();
    await act(async () => m.unmount());
  }
);

it('Content provides a retry action when a tool query fails', async () => {
  const retry = vi.fn(async () => {});
  const m = await mount(() =>
    createElement(ContentError, {
      error: new Error('Private query details'),
      retry,
    })
  );
  expect(
    m.root
      .findAll(n => n.type === 'Text' && n.props.accessibilityRole === 'alert')
      .map(n => n.props.children)
  ).toContain('Could not load Group content settings.');
  const button = m.root.findAll(
    n => n.type === 'Pressable' && n.props.onPress === retry
  )[0];
  await act(async () => (button.props.onPress as () => Promise<void>)());
  expect(retry).toHaveBeenCalledOnce();
  await act(async () => m.unmount());
});
