vi.unmock('@/convex/_generated/api');
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { discordAddon } from './discord-addon';
import type { Id } from '@/convex/_generated/dataModel';
const actions = vi.hoisted(() => ({
  roles: vi.fn(async () => [{ id: 'r', name: 'Guests' }]),
  retry: vi.fn(),
  reconnect: vi.fn(),
}));
vi.mock('@/hooks/convex/use-accounts', () => ({
  useHasLinkedProviders: () => ({ discord: true }),
}));
vi.mock('convex/react', async () => {
  const { getFunctionName } = await import('convex/server');

  return {
    useAction: (ref: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(ref);
      if (name.endsWith('listRoles')) return actions.roles;
      if (name.endsWith('reconnect')) return actions.reconnect;
      return async () => ({
        available: [{ id: 'b', name: 'Book club', icon: 'hash' }],
        invitable: [],
      });
    },
    useMutation: () => actions.retry,
    useQuery: (ref: Parameters<typeof getFunctionName>[0]) =>
      getFunctionName(ref).endsWith('sources')
        ? { suspension: 'bot' }
        : { status: 'failed', error: 'Missing permissions' },
  };
});
it('previews role restrictions and requires consent for the final server audience', async () => {
  const save = vi.fn();
  render(
    <discordAddon.ManageConfigComponent
      eventId={'event' as Id<'events'>}
      config={{ guildId: 'a', guildName: 'Old', admissionEnabled: true }}
      onSave={save}
      onDisable={vi.fn()}
      isSaving={false}
      event={{ title: 'Dinner', location: 'Secret cafe' }}
    />
  );
  fireEvent.click(screen.getByLabelText('Expand settings'));
  fireEvent.click(await screen.findByText('Book club'));
  fireEvent.click(screen.getByText('Selected roles'));
  expect(screen.queryByText(/Secret cafe/)).toBeNull();
  fireEvent.click(await screen.findByText('Guests'));
  expect(screen.getByText(/Old will no longer grant access/)).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Confirm access'));
  fireEvent.click(screen.getByText('Save Changes'));
  await waitFor(() =>
    expect(screen.queryByLabelText('Collapse settings')).toBeNull()
  );
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      guildId: 'b',
      guildIcon: 'hash',
      roleIds: ['r'],
      publicationMode: 'limited',
      confirmExpansion: true,
    })
  );
});
it('offers managers a retry and reconnect without changing saved settings', async () => {
  render(
    <discordAddon.ManageConfigComponent
      eventId={'event' as Id<'events'>}
      config={{ guildId: 'a', guildName: 'Old' }}
      onSave={vi.fn()}
      onDisable={vi.fn()}
      isSaving={false}
    />
  );
  expect(screen.getByText(/Old details may still be visible/)).toBeTruthy();
  fireEvent.click(screen.getByText('Retry sync'));
  await waitFor(() =>
    expect(screen.getByText('Reconnect').closest('button')).not.toBeDisabled()
  );
  fireEvent.click(screen.getByText('Reconnect'));
  await waitFor(() =>
    expect(actions.reconnect).toHaveBeenCalledWith({ eventId: 'event' })
  );
  expect(actions.retry).toHaveBeenCalledWith({ eventId: 'event' });
});
it('previews new publication settings and blocks unconfirmed admission', async () => {
  const setFormState = vi.fn();
  render(
    <discordAddon.CreateConfigComponent
      formState={{
        title: 'Dinner',
        location: 'Secret cafe',
        description: 'Meet downstairs',
      }}
      setFormState={setFormState}
    />
  );
  fireEvent.click(await screen.findByText('Book club'));
  expect(screen.getByText(/Everyone in the server/)).toBeTruthy();
  expect(screen.getByText('Secret cafe')).toBeTruthy();
  fireEvent.click(screen.getByText('Require approval'));
  expect(screen.getByText(/Request to join on Groupi/)).toBeTruthy();
  expect(screen.queryByText('Secret cafe')).toBeNull();
  expect(setFormState).toHaveBeenLastCalledWith(
    expect.objectContaining({
      addonConfigs: { discord: { guildId: '', guildName: '' } },
    })
  );
  fireEvent.click(screen.getByText('Confirm access'));
  expect(setFormState).toHaveBeenLastCalledWith(
    expect.objectContaining({
      addonConfigs: {
        discord: expect.objectContaining({
          admissionMode: 'approval',
          confirmExpansion: true,
          publicationMode: 'limited',
        }),
      },
    })
  );
});
it('keeps legacy admission off when editing only the announcement', async () => {
  const save = vi.fn();
  render(
    <discordAddon.ManageConfigComponent
      eventId={'event' as Id<'events'>}
      config={{ guildId: 'a', guildName: 'Old' }}
      onSave={save}
      onDisable={vi.fn()}
      isSaving={false}
      event={{ title: 'Dinner', location: 'Secret cafe' }}
    />
  );
  fireEvent.click(screen.getByLabelText('Expand settings'));
  await screen.findByText('Book club');
  expect(screen.getByText('Secret cafe')).toBeTruthy();
  expect(screen.queryByText('Join directly')).toBeNull();
  fireEvent.click(screen.getByText('Limited details'));
  fireEvent.click(screen.getByText('Save Changes'));
  await waitFor(() =>
    expect(screen.queryByLabelText('Collapse settings')).toBeNull()
  );
  expect(save).toHaveBeenCalledWith({
    guildId: 'a',
    guildName: 'Old',
    admissionEnabled: false,
    roleIds: [],
    admissionMode: 'direct',
    publicationMode: 'limited',
  });
});

it('shows loading on retry and keeps missing selected roles visible', async () => {
  const pending = Promise.withResolvers<{ id: string; name: string }[]>();
  actions.roles
    .mockRejectedValueOnce(new Error('offline'))
    .mockReturnValueOnce(pending.promise);
  render(
    <discordAddon.ManageConfigComponent
      eventId={'event' as Id<'events'>}
      config={{
        guildId: 'a',
        guildName: 'Old',
        admissionEnabled: true,
        roleIds: ['missing'],
      }}
      onSave={vi.fn()}
      onDisable={vi.fn()}
      isSaving={false}
    />
  );
  fireEvent.click(screen.getByLabelText('Expand settings'));
  fireEvent.click(await screen.findByText(/Couldn’t load roles/));
  expect(screen.getByText('Loading roles…')).toBeInTheDocument();
  pending.resolve([]);
  expect(await screen.findByLabelText('Unavailable role')).toBeChecked();
});
