import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConvexProvider, ConvexReactClient } from 'convex/react';
import { getFunctionName } from 'convex/server';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import {
  GroupDiscordSettings,
  GroupDiscordRetiredStatus,
} from './group-discord-settings';
const accountState = vi.hoisted(() => ({
  linked: undefined as boolean | undefined,
  linkSocial: vi.fn(),
}));
vi.mock('@/lib/auth-client', () => ({
  authClient: { linkSocial: accountState.linkSocial },
}));
Object.defineProperties(Element.prototype, {
  scrollIntoView: { configurable: true, value: () => {} },
  hasPointerCapture: { configurable: true, value: () => false },
  setPointerCapture: { configurable: true, value: () => {} },
  releasePointerCapture: { configurable: true, value: () => {} },
});

const discoveredServers = {
  available: [{ id: '123', name: 'Community', icon: null }],
  invitable: [],
};
vi.mock('@/hooks/convex/use-accounts', () => ({
  useHasLinkedProviders: () =>
    accountState.linked === undefined
      ? undefined
      : { discord: accountState.linked },
}));
beforeEach(() => {
  accountState.linked = undefined;
  accountState.linkSocial.mockReset().mockResolvedValue({});
});
vi.unmock('convex/react');
vi.unmock('@/convex/_generated/api');
it('selects a named channel after selecting a server and creates a Group role by default', async () => {
  accountState.linked = true;
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  vi.spyOn(client, 'watchQuery').mockImplementation(() => ({
    onUpdate: () => () => {},
    journal: () => undefined,
    localQueryResult: () => null,
  }));
  const action = vi
    .spyOn(client, 'action')
    .mockImplementation(async (...[functionRef]) => {
      switch (getFunctionName(functionRef)) {
        case 'discord/actions:getAvailableGuilds':
          return discoveredServers;
        case 'groupDiscord/actions:listSetupOptions':
          return {
            channels: [{ id: '456', name: 'welcome' }],
            roles: [{ id: '789', name: 'Community members' }],
          };
        default:
          return {};
      }
    });
  const mounted = render(
    <ConvexProvider client={client}>
      <GroupDiscordSettings groupId={'group-one' as Id<'groups'>} />
    </ConvexProvider>
  );
  const user = userEvent.setup();
  expect(
    screen.queryByText(/Setup does not change channel permissions/)
  ).not.toBeInTheDocument();
  const help = screen.getByRole('button', {
    name: 'About Discord permissions',
  });
  help.focus();
  await user.keyboard('{Enter}');
  expect(
    await screen.findByText(/Setup does not change channel permissions/)
  ).toBeVisible();
  await user.keyboard('{Escape}');
  expect(help).toHaveFocus();
  expect(
    screen.queryByRole('combobox', { name: 'Landing channel (optional)' })
  ).not.toBeInTheDocument();
  await user.click(await screen.findByRole('button', { name: 'Community' }));
  expect(action).toHaveBeenCalledWith(expect.anything(), {
    groupId: 'group-one',
    guildId: '123',
  });
  await user.click(
    await screen.findByRole('combobox', { name: 'Landing channel (optional)' })
  );
  await user.click(await screen.findByRole('option', { name: '#welcome' }));
  expect(
    screen.queryByRole('textbox', { name: /ID/i })
  ).not.toBeInTheDocument();
  await user.click(
    await screen.findByRole('button', { name: 'Save Discord connection' })
  );
  await waitFor(() => expect(action).toHaveBeenCalledTimes(3));
  const configure = action.mock.calls.find(
    ([reference]) =>
      getFunctionName(reference) === 'groupDiscord/actions:configure'
  );
  expect(configure?.[1]).toEqual({
    groupId: 'group-one',
    guildId: '123',
    mode: 'role',
    landingChannelId: '456',
  });
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Discord connection saved'
  );
  mounted.unmount();
  await client.close();
});
it('shows blocked setup guidance without offering a second configuration', async () => {
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  vi.spyOn(client, 'watchQuery').mockImplementation(() => ({
    onUpdate: () => () => {},
    journal: () => undefined,
    localQueryResult: () => ({
      guildId: '123',
      guildName: 'Community',
      mode: 'role',
      generation: 1,
      status: 'blocked',
      error: 'Move the bot role above the Group role.',
    }),
  }));
  const mounted = render(
    <ConvexProvider client={client}>
      <GroupDiscordSettings groupId={'group-one' as Id<'groups'>} />
    </ConvexProvider>
  );
  expect(screen.getByText(/Setup needs attention/)).toHaveTextContent(
    'Move the bot role above the Group role.'
  );
  expect(
    screen.queryByRole('button', { name: 'Save Discord connection' })
  ).not.toBeInTheDocument();
  mounted.unmount();
  await client.close();
});
it('announces pending setup accessibly while further configuration is unavailable', async () => {
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  vi.spyOn(client, 'watchQuery').mockImplementation(() => ({
    onUpdate: () => () => {},
    journal: () => undefined,
    localQueryResult: () => ({
      guildId: '123',
      guildName: 'Community',
      mode: 'role',
      generation: 1,
      status: 'pending',
    }),
  }));
  const mounted = render(
    <ConvexProvider client={client}>
      <GroupDiscordSettings groupId={'group-one' as Id<'groups'>} />
    </ConvexProvider>
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'Discord setup is in progress.'
  );
  expect(
    screen.queryByRole('button', { name: 'Save Discord connection' })
  ).not.toBeInTheDocument();
  mounted.unmount();
  await client.close();
});
it('explains membership consequences before explicitly saving a discovered server', async () => {
  accountState.linked = true;
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  vi.spyOn(client, 'watchQuery').mockImplementation(() => ({
    onUpdate: () => () => {},
    journal: () => undefined,
    localQueryResult: () => null,
  }));
  const action = vi
    .spyOn(client, 'action')
    .mockImplementation(async (...args) =>
      getFunctionName(args[0]) === 'discord/actions:getAvailableGuilds'
        ? discoveredServers
        : { channels: [], roles: [] }
    );
  const mounted = render(
    <ConvexProvider client={client}>
      <GroupDiscordSettings groupId={'group-one' as Id<'groups'>} />
    </ConvexProvider>
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Community' }));
  expect(screen.getByRole('button', { name: 'Community' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await user.click(
    screen.getByRole('radio', { name: 'Server membership only' })
  );
  expect(
    screen.getByText(/may remove or ban enrolled server members/)
  ).toHaveTextContent('exclusive');
  await user.click(
    screen.getByRole('button', { name: 'Save Discord connection' })
  );
  await waitFor(() => expect(action).toHaveBeenCalledTimes(3));
  const configure = action.mock.calls.find(
    ([reference]) =>
      getFunctionName(reference) === 'groupDiscord/actions:configure'
  );
  expect(configure?.[1]).toEqual({
    groupId: 'group-one',
    guildId: '123',
    mode: 'membership',
  });
  mounted.unmount();
  await client.close();
});

it('shows membership permission guidance when setup is blocked', async () => {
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
      status: 'blocked',
      error: 'Missing moderation permissions.',
    }),
  }));
  const mounted = render(
    <ConvexProvider client={client}>
      <GroupDiscordSettings groupId={'group-one' as Id<'groups'>} />
    </ConvexProvider>
  );
  expect(screen.getByText(/Setup needs attention/)).toHaveTextContent(
    'Kick Members and Ban Members'
  );
  expect(
    screen.queryByRole('button', { name: 'Save Discord connection' })
  ).not.toBeInTheDocument();
  mounted.unmount();
  await client.close();
});
it('requires an explicit handback acknowledgement before disabling', async () => {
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
  const mounted = render(
    <ConvexProvider client={client}>
      <GroupDiscordSettings groupId={'group-one' as Id<'groups'>} />
    </ConvexProvider>
  );
  const user = userEvent.setup();
  const disable = screen.getByRole('button', {
    name: 'Disable Discord connection',
  });
  await user.click(disable);
  expect(
    screen.getByRole('button', { name: 'Confirm disable' })
  ).toBeDisabled();
  await user.click(
    screen.getByRole('checkbox', { name: 'I understand Discord handback' })
  );
  await user.click(screen.getByRole('button', { name: 'Confirm disable' }));
  await waitFor(() => expect(mutation).toHaveBeenCalled());
  expect(getFunctionName(mutation.mock.calls[0][0])).toBe(
    'groupDiscord/mutations:disable'
  );
  expect(mutation.mock.calls[0][1]).toEqual({
    groupId: 'group-one',
    acknowledgeHandback: true,
  });
  mounted.unmount();
  await client.close();
});

it('shows retired cleanup on the old Group link and hides unauthorized summaries', async () => {
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  let visible = true;
  const watch = vi.spyOn(client, 'watchQuery').mockImplementation(() => ({
    onUpdate: () => () => {},
    journal: () => undefined,
    localQueryResult: () =>
      visible
        ? {
            status: 'disabled',
            groupDeleted: true,
            cleanupPending: true,
            synchronizationError:
              'Discord bot permissions lost; cleanup pending.',
          }
        : null,
  }));
  const mounted = render(
    <ConvexProvider client={client}>
      <GroupDiscordRetiredStatus groupId={'group-one' as Id<'groups'>} />
    </ConvexProvider>
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'Discord bot permissions lost'
  );
  expect(watch.mock.calls[0][1]).toEqual({
    groupId: 'group-one',
    retiredOnly: true,
  });
  mounted.unmount();
  visible = false;
  const hidden = render(
    <ConvexProvider client={client}>
      <GroupDiscordRetiredStatus groupId={'group-one' as Id<'groups'>} />
    </ConvexProvider>
  );
  expect(screen.queryByText('Discord handback')).not.toBeInTheDocument();
  hidden.unmount();
  await client.close();
});

it.each([false, true])(
  'refreshes metadata once for linked managers, without a Refresh control (failure: %s)',
  async failure => {
    accountState.linked = true;
    const client = new ConvexReactClient('https://fixture.convex.cloud', {
      unsavedChangesWarning: false,
    });
    vi.spyOn(client, 'watchQuery').mockImplementation(() => ({
      onUpdate: () => () => {},
      journal: () => undefined,
      localQueryResult: () => ({
        guildId: '123',
        guildName: 'Community',
        mode: 'role',
        generation: 4,
        status: 'active',
      }),
    }));
    const action = vi.spyOn(client, 'action');
    if (failure)
      action.mockRejectedValue(new Error('Server permission changed.'));
    else action.mockResolvedValue(null);
    const mutation = vi.spyOn(client, 'mutation');
    const element = (
      <ConvexProvider client={client}>
        <GroupDiscordSettings groupId={'group-one' as Id<'groups'>} />
      </ConvexProvider>
    );
    const mounted = render(element);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    mounted.rerender(element);
    expect(getFunctionName(action.mock.calls[0][0])).toBe(
      'groupDiscord/actions:refreshMetadata'
    );
    expect(action.mock.calls[0][1]).toEqual({ groupId: 'group-one' });
    expect(mutation).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: /Refresh/ })
    ).not.toBeInTheDocument();
    expect(screen.getByText('Connected')).toBeVisible();
    expect(screen.queryByText(/123/)).not.toBeInTheDocument();
    if (failure)
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Server permission changed.'
      );
    mounted.unmount();
    await client.close();
  }
);
it('starts account linking directly and keeps server and channel controls hidden when unlinked', async () => {
  accountState.linked = false;
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  vi.spyOn(client, 'watchQuery').mockImplementation(() => ({
    onUpdate: () => () => {},
    journal: () => undefined,
    localQueryResult: () => null,
  }));
  const action = vi.spyOn(client, 'action');
  const mounted = render(
    <ConvexProvider client={client}>
      <GroupDiscordSettings groupId={'group-one' as Id<'groups'>} />
    </ConvexProvider>
  );
  expect(screen.queryByText('Select a Discord server')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('combobox', { name: 'Landing channel (optional)' })
  ).not.toBeInTheDocument();
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: 'Link Discord' }));
  expect(accountState.linkSocial).toHaveBeenCalledWith({
    provider: 'discord',
    scopes: ['identify', 'guilds'],
    callbackURL: `${window.location.origin}/groups/group-one/settings/addons#group-discord-heading`,
  });
  expect(action).not.toHaveBeenCalled();
  mounted.unmount();
  await client.close();
});
it('cancels handback using the keyboard and restores focus without a mutation', async () => {
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  vi.spyOn(client, 'watchQuery').mockImplementation(() => ({
    onUpdate: () => () => {},
    journal: () => undefined,
    localQueryResult: () => ({
      guildId: '123',
      guildName: 'Community',
      mode: 'role',
      generation: 1,
      status: 'active',
    }),
  }));
  const mutation = vi.spyOn(client, 'mutation');
  const mounted = render(
    <ConvexProvider client={client}>
      <GroupDiscordSettings groupId={'group-one' as Id<'groups'>} />
    </ConvexProvider>
  );
  const user = userEvent.setup();
  const trigger = screen.getByRole('button', {
    name: 'Disable Discord connection',
  });
  trigger.focus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('alertdialog')).toBeVisible();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  expect(mutation).not.toHaveBeenCalled();
  mounted.unmount();
  await client.close();
});

it('requests only the selected Group mode capabilities through the existing bot install flow', async () => {
  accountState.linked = true;
  vi.stubEnv('NEXT_PUBLIC_DISCORD_CLIENT_ID', 'fixture-client');
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  vi.spyOn(client, 'watchQuery').mockImplementation(() => ({
    onUpdate: () => () => {},
    journal: () => undefined,
    localQueryResult: () => null,
  }));
  const action = vi
    .spyOn(client, 'action')
    .mockImplementation(async (...[functionRef]) =>
      getFunctionName(functionRef) === 'discord/actions:getAvailableGuilds'
        ? {
            ...discoveredServers,
            invitable: [{ id: '321', name: 'Another server', icon: null }],
          }
        : { channels: [], roles: [] }
    );
  const mounted = render(
    <ConvexProvider client={client}>
      <GroupDiscordSettings groupId={'group-one' as Id<'groups'>} />
    </ConvexProvider>
  );
  const invite = await screen.findByRole('link', {
    name: 'Add bot to Another server',
  });
  expect(
    new URL(invite.getAttribute('href')!).searchParams.get('permissions')
  ).toBe('268435585');
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Community' }));
  await user.click(
    screen.getByRole('radio', { name: 'Server membership only' })
  );
  const update = screen.getByRole('link', { name: 'Update bot permissions' });
  expect(
    new URL(update.getAttribute('href')!).searchParams.get('permissions')
  ).toBe('135');
  expect(
    action.mock.calls.some(
      ([ref]) => getFunctionName(ref) === 'groupDiscord/actions:configure'
    )
  ).toBe(false);
  mounted.unmount();
  await client.close();
  vi.unstubAllEnvs();
});
