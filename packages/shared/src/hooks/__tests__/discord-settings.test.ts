import { getFunctionName } from 'convex/server';
import { createRequire } from 'node:module';
import { createElement, useLayoutEffect } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDiscordEventSettingsHooks, createGroupDiscordHooks } from '..';
import { api } from '../../../../../convex/_generated/api';
import type { Id } from '../../../../../convex/_generated/dataModel';

const nativeRequire = createRequire(
  new URL('../../../../mobile/package.json', import.meta.url)
);
const renderer = nativeRequire(
  nativeRequire.resolve('react-test-renderer', {
    paths: [nativeRequire.resolve('@testing-library/react-native')],
  })
);
const { act } = renderer;
let tree: { unmount(): void };
async function mount<T>(useValue: () => T) {
  let current: T;
  function Probe() {
    const value = useValue();
    useLayoutEffect(() => {
      current = value;
    });
    return null;
  }
  await act(async () => {
    tree = renderer.create(createElement(Probe));
  });
  return () => current;
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  vi.unstubAllGlobals();
});

it('keeps unavailable roles after retry and requires confirmation before widening access', async () => {
  const list = vi
    .fn()
    .mockRejectedValueOnce(new Error())
    .mockResolvedValue([{ id: '1', name: 'Host' }]);
  const { useDiscordSettings, useDiscordRoles } =
    createDiscordEventSettingsHooks(() => list);
  const saved = {
    guildId: '100',
    guildName: 'Club',
    guildIcon: 'icon',
    admissionEnabled: true,
    roleIds: ['1', '2'],
  };
  const change = vi.fn();
  const read = await mount(() => {
    const settings = useDiscordSettings(saved, saved, change);
    return { ...settings, ...useDiscordRoles(settings.draft) };
  });
  expect(read().roles).toBeNull();
  await act(async () => read().retry());
  expect(read().options).toEqual([
    { id: '1', name: 'Host' },
    { id: '2', name: 'Unavailable role' },
  ]);
  await act(async () => read().change({ audience: 'all' }));
  expect(change).toHaveBeenLastCalledWith({ guildId: '', guildName: '' });
  const key = read().result.confirmation?.key;
  expect(key).toBeTruthy();
  await act(async () => read().commit(read().draft, key));
  expect(change).toHaveBeenLastCalledWith(
    expect.objectContaining({
      guildId: '100',
      guildIcon: 'icon',
      roleIds: [],
      confirmExpansion: true,
      publicationMode: 'limited',
    })
  );
  await act(async () => read().change({ guildId: '200', guildName: 'Other' }));
  expect(read().result.config).toBeUndefined();
  expect(read().result.confirmation?.message).toContain('Other');
});

const group = { groupId: 'club' as Id<'groups'> };
function groupHooks(connection: unknown = null) {
  const actions = {
    getAvailableGuilds: vi.fn().mockResolvedValue({
      available: [{ id: '100', name: 'Club' }],
      invitable: [],
    }),
    configure: vi.fn(),
    refreshMetadata: vi.fn().mockResolvedValue(null),
    connect: vi
      .fn()
      .mockResolvedValueOnce({ requiresConsent: true })
      .mockResolvedValue({}),
  };
  const disable = vi.fn();
  const hooks = createGroupDiscordHooks(api, {
    useQuery: vi.fn().mockReturnValue(connection),
    useMutation: vi.fn().mockReturnValue(disable),
    useAction: vi
      .fn()
      .mockImplementation(
        ref =>
          actions[getFunctionName(ref).split(':')[1] as keyof typeof actions]
      ),
  });
  return { ...hooks, ...actions, disable };
}

it('discovers servers and saves trimmed role and landing channel settings', async () => {
  const hooks = groupHooks();
  const read = await mount(() => hooks.useGroupDiscordSettings(group));
  await act(async () => read().save());
  expect(read().error).toContain('server ID');
  expect(hooks.configure).not.toHaveBeenCalled();
  await act(async () => read().loadGuilds());
  expect(read().guilds?.available[0].name).toBe('Club');
  await act(async () => {
    read().setGuildId(' 100 ');
    read().setRoleId(' 42 ');
    read().setLandingChannelId(' 20 ');
  });
  await act(async () => read().save());
  expect(hooks.configure).toHaveBeenCalledWith({
    ...group,
    guildId: '100',
    mode: 'role',
    roleId: '42',
    landingChannelId: '20',
  });
  expect(read().message).toContain('saved');
});

it('refreshes once on mount, allows manual refresh and confirms handback on disable', async () => {
  const hooks = groupHooks({ status: 'active', generation: 1, guildId: '100' });
  hooks.refreshMetadata.mockRejectedValueOnce(new Error('Permission denied'));
  const read = await mount(() =>
    hooks.useGroupDiscordSettings(group, { refreshMetadataOnMount: true })
  );
  expect(read().error).toBe('Permission denied');
  expect(hooks.refreshMetadata).toHaveBeenCalledTimes(1);
  await act(async () => read().refreshServerDetails());
  expect(hooks.refreshMetadata).toHaveBeenCalledTimes(2);
  expect(read().error).toBe('');
  await act(async () => read().setHandbackConfirmed(true));
  await act(async () => read().disable());
  expect(hooks.disable).toHaveBeenCalledWith({
    ...group,
    acknowledgeHandback: true,
  });
  expect(read().handbackConfirmed).toBe(false);
});

it('requests consent only when required and lets the member resume enrollment', async () => {
  const hooks = groupHooks();
  const consent = vi.fn();
  const read = await mount(() =>
    hooks.useGroupDiscordEnrollment(group, consent)
  );
  await act(async () => read().connect());
  expect(hooks.connect).toHaveBeenCalledWith({ ...group, consent: true });
  expect(read().message).toContain('After authorizing');
  await act(async () => read().connect());
  expect(consent).toHaveBeenCalledTimes(1);
  expect(read().message).toContain('connection requested');
});
