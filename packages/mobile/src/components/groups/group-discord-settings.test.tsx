import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { act, createElement, type ReactNode } from 'react';
import { ConvexProvider, ConvexReactClient } from 'convex/react';
import { getFunctionName } from 'convex/server';
import { expect, it, vi } from 'vitest';
import type { Id } from 'convex/_generated/dataModel';
vi.unmock('react');
vi.unmock('convex/react');
vi.unmock('convex/_generated/api');
vi.unmock('@groupi/shared/hooks');
vi.mock('../../lib/auth-client', () => ({
  authClient: { linkSocial: vi.fn() },
}));
vi.mock('../../lib/native-auth', () => ({
  getNativeAuthCallbackPath: vi.fn(),
}));
vi.mock('uniwind', () => ({
  withUniwind: (component: unknown) => component,
  useCSSVariable: () => 'transparent',
}));
import {
  GroupDiscordSettings,
  GroupDiscordRetiredStatus,
} from './group-discord-settings';
const require = createRequire(import.meta.url);
interface Node {
  type: unknown;
  props: Record<string, unknown>;
}
interface Mounted {
  root: { findAll: (test: (node: Node) => boolean) => Node[] };
  unmount: () => void;
}
const renderer = require(
  require.resolve('react-test-renderer', {
    paths: [
      dirname(require.resolve('@testing-library/react-native/package.json')),
    ],
  })
) as { create: (element: ReactNode) => Mounted };
it('selects a Discord server, named role, and named channel before saving', async () => {
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  vi.spyOn(client, 'watchQuery').mockImplementation((...[query]) => ({
    onUpdate: () => () => {},
    journal: () => undefined,
    localQueryResult: () =>
      getFunctionName(query) === 'accounts/queries:hasLinkedProvider'
        ? { discord: true }
        : null,
  }));
  let rejectOptions!: (error: Error) => void;
  const firstOptions = new Promise<never>((_, reject) => {
    rejectOptions = reject;
  });
  let attempts = 0;
  const action = vi
    .spyOn(client, 'action')
    .mockImplementation(async (...[ref]) => {
      switch (getFunctionName(ref)) {
        case 'discord/actions:getAvailableGuilds':
          return {
            available: [{ id: '123', name: 'Community', icon: null }],
            invitable: [],
          };
        case 'groupDiscord/actions:listSetupOptions':
          if (++attempts === 1) return firstOptions;
          return {
            channels: [{ id: '789', name: 'welcome' }],
            roles: [{ id: '456', name: 'Readers' }],
          };
        default:
          return {};
      }
    });
  let mounted!: Mounted;
  await act(async () => {
    mounted = renderer.create(
      createElement(
        ConvexProvider,
        { client },
        createElement(GroupDiscordSettings, {
          groupId: 'group-one' as Id<'groups'>,
        })
      )
    );
  });
  const button = (label: string) =>
    mounted.root.findAll(
      n =>
        n.type === 'Pressable' &&
        (n.props.accessibilityLabel === label || n.props.children === label)
    )[0];
  const press = async (label: string) => {
    await act(async () => (button(label).props.onPress as () => void)());
  };

  expect(button('Landing channel (optional)')).toBeUndefined();
  await press('Choose Community');
  expect(button('Save Discord connection')).toBeUndefined();
  await act(async () => rejectOptions(new Error('Provider unavailable')));
  expect(button('Save Discord connection')).toBeUndefined();
  await press('Retry loading channels and roles');
  await press('Landing channel (optional)');
  await press('#welcome');
  await press('Group role option');
  await press('Readers');
  await press('Save Discord connection');

  expect(mounted.root.findAll(n => n.type === 'TextInput')).toHaveLength(0);
  const configure = action.mock.calls.find(
    ([ref]) => getFunctionName(ref) === 'groupDiscord/actions:configure'
  );
  expect(configure?.[1]).toEqual({
    groupId: 'group-one',
    guildId: '123',
    mode: 'role',
    roleId: '456',
    landingChannelId: '789',
  });
  await act(async () => mounted.unmount());
  await client.close();
});
it('requires explicit handback acknowledgement before native disable', async () => {
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  vi.spyOn(client, 'watchQuery').mockImplementation(() => ({
    onUpdate: () => () => {},
    journal: () => undefined,
    localQueryResult: () => ({
      guildId: '123',
      guildName: 'Community',
      mode: 'membership',
      generation: 1,
      status: 'active',
    }),
  }));
  const mutation = vi.spyOn(client, 'mutation').mockResolvedValue(null);
  let mounted!: Mounted;
  await act(async () => {
    mounted = renderer.create(
      createElement(
        ConvexProvider,
        { client },
        createElement(GroupDiscordSettings, {
          groupId: 'group-one' as Id<'groups'>,
        })
      )
    );
  });
  const button = (text: string) =>
    mounted.root.findAll(
      n => n.props.children === text && typeof n.props.onPress === 'function'
    )[0];
  expect(button('Disable Discord connection').props.disabled).toBe(true);
  await act(async () => {
    (button('I understand Discord handback').props.onPress as () => void)();
  });
  await act(async () => {
    (button('Disable Discord connection').props.onPress as () => void)();
  });
  expect(getFunctionName(mutation.mock.calls[0][0])).toBe(
    'groupDiscord/mutations:disable'
  );
  expect(mutation.mock.calls[0][1]).toEqual({
    groupId: 'group-one',
    acknowledgeHandback: true,
  });
  await act(async () => mounted.unmount());
  await client.close();
});

it('announces retired cleanup on the native old Group link', async () => {
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  const watch = vi.spyOn(client, 'watchQuery').mockImplementation(() => ({
    onUpdate: () => () => {},
    journal: () => undefined,
    localQueryResult: () => ({
      status: 'disabled',
      groupDeleted: true,
      cleanupPending: true,
      synchronizationError: 'Discord cleanup blocked by hierarchy.',
    }),
  }));
  let mounted!: Mounted;
  await act(async () => {
    mounted = renderer.create(
      createElement(
        ConvexProvider,
        { client },
        createElement(GroupDiscordRetiredStatus, {
          groupId: 'group-one' as Id<'groups'>,
        })
      )
    );
  });
  expect(watch.mock.calls[0][1]).toEqual({
    groupId: 'group-one',
    retiredOnly: true,
  });
  expect(
    mounted.root.findAll(
      n =>
        n.props.accessibilityLiveRegion === 'polite' &&
        n.props.children === 'Discord cleanup blocked by hierarchy.'
    ).length
  ).toBeGreaterThan(0);
  await act(async () => mounted.unmount());
  await client.close();
});
