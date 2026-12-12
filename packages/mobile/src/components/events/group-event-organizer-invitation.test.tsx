import { Pressable } from 'react-native';
import { useMutation, useQuery } from 'convex/react';
import { createGroupEventOrganizerHooks } from '@groupi/shared/hooks';
import { api } from 'convex/_generated/api';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { act, createElement, type ReactNode } from 'react';
import { getFunctionName } from 'convex/server';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Id } from 'convex/_generated/dataModel';
import { router } from 'expo-router';

const require = createRequire(import.meta.url);
interface Host {
  props: Record<string, unknown>;
  children: (Host | string)[];
}
interface Mounted {
  root: { findAllByType: (type: string) => Host[] };
  unmount: () => void;
}
const renderer = require(
  require.resolve('react-test-renderer', {
    paths: [
      dirname(require.resolve('@testing-library/react-native/package.json')),
    ],
  })
) as { create: (element: ReactNode) => Mounted };
const boundary = vi.hoisted(() => ({
  watchQuery: vi.fn(),
  mutation: vi.fn(),
  setAuth: vi.fn(),
  clearAuth: vi.fn(),
}));
vi.unmock('react');
vi.unmock('convex/react');
vi.unmock('@groupi/shared/hooks');
vi.unmock('convex/_generated/api');
vi.unmock('@convex-dev/better-auth/react');
vi.unmock('../../providers/convex-provider');
vi.mock('../../lib/convex', () => ({ convex: boundary }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../lib/auth-client', () => ({
  authClient: {
    useSession: () => ({
      data: { user: { id: 'viewer' }, session: { id: 'session' } },
      isPending: false,
    }),
    convex: { token: async () => ({ data: { token: 'fixture-token' } }) },
  },
}));
import { ConvexClientProvider } from '../../providers/convex-provider';
import { GroupEventOrganizerInvitation } from './group-event-organizer-invitation';
import { GroupEventAssociation } from './group-event-association';
const { useGroupEventOrganizerRemoval: useRemoval } =
  createGroupEventOrganizerHooks(api, { useMutation, useQuery });
const eventId = 'event' as Id<'events'>;
const personId = 'recipient' as Id<'persons'>;
let context: Record<string, unknown> | null;
let offer: Record<string, unknown> | null;
const listeners = new Set<() => void>();
beforeEach(() => {
  vi.clearAllMocks();
  listeners.clear();
  context = {
    groupId: 'group',
    eligible: true,
    isManager: false,
    effectiveRole: 'ATTENDEE',
    membershipId: 'membership',
  };
  offer = {
    eventId,
    offerId: 'offer',
    recipientId: personId,
    status: 'PENDING',
  };
  boundary.watchQuery.mockImplementation(reference => ({
    localQueryResult: () =>
      getFunctionName(reference).endsWith(':getMyOffer') ? offer : context,
    onUpdate: (callback: () => void) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    journal: () => undefined,
  }));
  boundary.setAuth.mockImplementation((_token, callback) => callback(true));
  boundary.mutation.mockImplementation(async (_reference, args) => {
    offer = { ...offer, status: args.decision };
    for (const listener of listeners) listener();
    return offer;
  });
});
async function mount() {
  let mounted: Mounted | undefined;
  await act(async () => {
    mounted = renderer.create(
      createElement(
        ConvexClientProvider,
        null,
        createElement(GroupEventOrganizerInvitation, { eventId, personId })
      )
    );
  });
  return mounted!;
}
function text(host: Host): string {
  return host.children
    .map(child => (typeof child === 'string' ? child : text(child)))
    .join('');
}
function button(mounted: Mounted, label: string) {
  return mounted.root
    .findAllByType('Pressable')
    .find(host => host.props.accessibilityLabel === label);
}
it.each([true, false])(
  'shows native owning Group attribution with permitted navigation %s',
  async canOpenGroup => {
    context = { ...context, groupName: 'Readers', canOpenGroup };
    let mounted: Mounted;
    await act(async () => {
      mounted = renderer.create(
        createElement(
          ConvexClientProvider,
          null,
          createElement(GroupEventAssociation, { eventId })
        )
      );
    });
    expect(
      mounted!.root
        .findAllByType('Text')
        .some(host => text(host) === 'Group Event · Readers')
    ).toBe(true);
    const link = mounted!.root
      .findAllByType('Pressable')
      .find(host => host.props.accessibilityRole === 'link');
    if (canOpenGroup) {
      await act(async () => {
        (link!.props.onPress as () => void)();
      });
      expect(router.push).toHaveBeenCalledWith('/groups/group');
    } else expect(link).toBeUndefined();
    await act(async () => mounted!.unmount());
  }
);
it.each(['ACCEPTED', 'DECLINED'] as const)(
  'announces the recipient’s Organizer decision %s',
  async decision => {
    const mounted = await mount();
    const action = button(
      mounted,
      decision === 'ACCEPTED' ? 'Accept Organizer role' : 'Decline'
    );
    expect(action?.props.role).toBe('button');
    await act(async () => {
      await (action!.props.onPress as () => Promise<void>)();
    });
    const [reference, args] = boundary.mutation.mock.calls[0];
    expect(getFunctionName(reference)).toBe(
      'groupEvents/organizerMutations:respond'
    );
    expect(args).toEqual({ eventId, offerId: 'offer', decision });
    const announcement = mounted.root
      .findAllByType('Text')
      .find(host => host.props.accessibilityLiveRegion === 'polite');
    expect(text(announcement!)).toBe(
      decision === 'ACCEPTED'
        ? 'Organizer role accepted.'
        : 'Organizer invitation declined.'
    );
    await act(async () => mounted.unmount());
  }
);
it.each(['another person', 'no participation', 'no offer'] as const)(
  'hides native invitation actions for %s',
  async reason => {
    if (reason === 'another person') offer = { ...offer, recipientId: 'other' };
    if (reason === 'no participation')
      context = { ...context, membershipId: null };
    if (reason === 'no offer') offer = null;
    const mounted = await mount();
    expect(button(mounted, 'Accept Organizer role')).toBeUndefined();
    expect(boundary.mutation).not.toHaveBeenCalled();
    await act(async () => mounted.unmount());
  }
);
it('retains the native decision after failure and permits retry', async () => {
  boundary.mutation.mockRejectedValueOnce(new Error('temporarily unavailable'));
  const mounted = await mount();
  await act(async () => {
    await (
      button(mounted, 'Accept Organizer role')!.props
        .onPress as () => Promise<void>
    )();
  });
  expect(
    mounted.root
      .findAllByType('Text')
      .some(
        host =>
          host.props.accessibilityRole === 'alert' &&
          text(host) === 'temporarily unavailable'
      )
  ).toBe(true);
  await act(async () => {
    await (
      button(mounted, 'Accept Organizer role')!.props
        .onPress as () => Promise<void>
    )();
  });
  expect(boundary.mutation).toHaveBeenCalledTimes(2);
  await act(async () => mounted.unmount());
});

it.each([
  {
    isManager: false,
    namedRole: 'ORGANIZER',
    target: undefined,
    allowed: true,
  },
  { isManager: true, namedRole: null, target: undefined, allowed: false },
  {
    isManager: false,
    namedRole: 'ORGANIZER',
    target: personId,
    allowed: false,
  },
  { isManager: true, namedRole: null, target: personId, allowed: true },
])(
  'enforces native named versus derived authority $isManager/$namedRole/$target',
  async fixture => {
    context = { ...context, ...fixture };
    function Harness() {
      const action = useRemoval({ eventId });
      return createElement(Pressable, {
        accessibilityLabel: 'Remove role',
        onPress: () => action.remove(fixture.target),
      });
    }
    let mounted: Mounted;
    await act(async () => {
      mounted = renderer.create(
        createElement(ConvexClientProvider, null, createElement(Harness))
      );
    });
    await act(async () => {
      await (
        button(mounted!, 'Remove role')!.props.onPress as () => Promise<void>
      )();
    });
    if (fixture.allowed) {
      const [reference, args] = boundary.mutation.mock.calls[0];
      expect(getFunctionName(reference)).toBe(
        `groupEvents/organizerMutations:${fixture.target ? 'revoke' : 'resign'}`
      );
      expect(args).toEqual(
        fixture.target ? { eventId, personId } : { eventId }
      );
    } else expect(boundary.mutation).not.toHaveBeenCalled();
    await act(async () => mounted!.unmount());
  }
);
