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
vi.mock('uniwind', () => ({
  withUniwind: (component: unknown) => component,
  useCSSVariable: () => 'transparent',
}));
import { DiscordConfig, DiscordSync } from './discord-config';
vi.mock('../ui/button', () => ({ Button: 'Button' }));
vi.mock('../ui/text', () => ({ Text: 'Text' }));
vi.mock('../ui/switch', () => ({ Switch: 'Switch' }));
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

it('requires fresh consent after switching Discord servers and clears old roles', async () => {
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  vi.spyOn(client, 'action').mockImplementation(async (...[ref]) =>
    getFunctionName(ref).endsWith('listRoles')
      ? [{ id: 'r', name: 'Guest' }]
      : { available: [{ id: 'b', name: 'Books', icon: 'hash' }], invitable: [] }
  );
  const previous = {
    guildId: 'a',
    guildName: 'Old',
    roleIds: ['old'],
    admissionEnabled: true,
  };
  const update = vi.fn();
  let mounted!: Mounted;
  await act(async () => {
    mounted = renderer.create(
      createElement(
        ConvexProvider,
        { client },
        createElement(DiscordConfig, {
          initial: previous,
          previous,
          event: {
            title: 'Dinner',
            location: 'Secret cafe',
            eventUrl: 'https://groupi.gg/event/a',
          },
          onChange: update,
        })
      )
    );
  });
  async function press(label: string) {
    const button = mounted.root.findAll(
      n =>
        n.props.accessibilityLabel === label &&
        typeof n.props.onPress === 'function'
    )[0];
    expect(button, label).toBeTruthy();
    await act(async () => {
      (button.props.onPress as () => void)();
    });
  }
  await press('Books');
  expect(update).toHaveBeenLastCalledWith({ guildId: '', guildName: '' });
  await press('Confirm access');
  expect(update).toHaveBeenLastCalledWith(
    expect.objectContaining({
      guildId: 'b',
      guildIcon: 'hash',
      roleIds: [],
      confirmExpansion: true,
    })
  );
  await press('Selected roles');
  expect(update).toHaveBeenLastCalledWith({ guildId: '', guildName: '' });
  await press('Guest');
  await press('Confirm access');
  expect(update).toHaveBeenLastCalledWith(
    expect.objectContaining({
      roleIds: ['r'],
      publicationMode: 'limited',
      confirmExpansion: true,
    })
  );
  expect(
    mounted.root.findAll(n => n.props.children === 'Secret cafe')
  ).toHaveLength(0);
  await press('Full details');
  expect(
    mounted.root.findAll(n => n.props.children === 'Secret cafe').length
  ).toBeGreaterThan(0);
  expect(
    mounted.root.findAll(n =>
      String(n.props.children).includes('Everyone in the server')
    ).length
  ).toBeGreaterThan(0);
  expect(update).toHaveBeenLastCalledWith({ guildId: '', guildName: '' });
  await act(async () => mounted.unmount());
  await client.close();
});

it('routes retry and reconnect to the saved Event', async () => {
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  vi.spyOn(client, 'watchQuery').mockImplementation((...[ref]) => ({
    onUpdate: () => () => {},
    journal: () => undefined,
    localQueryResult: () =>
      getFunctionName(ref).endsWith('sources')
        ? { suspension: 'bot' }
        : { status: 'failed', error: 'Missing permissions' },
  }));
  const action = vi.spyOn(client, 'action').mockResolvedValue(null);
  const mutation = vi.spyOn(client, 'mutation').mockResolvedValue(null);
  let mounted!: Mounted;
  await act(async () => {
    mounted = renderer.create(
      createElement(
        ConvexProvider,
        { client },
        createElement(DiscordSync, { eventId: 'event' as Id<'events'> })
      )
    );
  });
  for (const label of ['Retry sync', 'Reconnect']) {
    const button = mounted.root.findAll(
      n => n.type === 'Button' && n.props.children === label
    )[0];
    await act(async () => {
      await (button.props.onPress as () => Promise<void>)();
    });
  }
  expect(getFunctionName(mutation.mock.calls[0][0])).toBe(
    'discord/mutations:retryDiscordSync'
  );
  expect(getFunctionName(action.mock.calls[0][0])).toBe(
    'discord/admission:reconnect'
  );
  expect(action.mock.calls[0][1]).toEqual({ eventId: 'event' });
  await act(async () => mounted.unmount());
  await client.close();
});
