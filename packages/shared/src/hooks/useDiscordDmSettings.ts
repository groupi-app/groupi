import { useState } from 'react';

import type { DiscordDmType } from '../notifications/discordDm';

interface DiscordDmSettings {
  accounts: { id: string; discordUserId: string }[];
  linkedAccountId?: string;
  status: 'off' | 'testing' | 'failed' | 'active' | 'paused';
  types: DiscordDmType[];
}

interface DeliverySelection {
  linkedAccountId: string;
  types: DiscordDmType[];
}

export function useDiscordDmSettings(
  settings: DiscordDmSettings | undefined,
  actions: {
    connect: () => Promise<void>;
    test: (selection: DeliverySelection) => Promise<{ success: boolean }>;
    save: (selection: DeliverySelection) => Promise<unknown>;
    disable: () => Promise<unknown>;
  }
) {
  const [accountDraft, setAccountDraft] = useState<string>();
  const [typesDraft, setTypesDraft] = useState<DiscordDmType[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const account =
    settings?.accounts.find(item => item.id === accountDraft) ??
    settings?.accounts.find(item => item.id === settings.linkedAccountId) ??
    settings?.accounts[0];
  const types = typesDraft ?? settings?.types ?? [];
  const status = settings?.status ?? 'off';
  const currentDestination = account?.id === settings?.linkedAccountId;
  const canSave = currentDestination && status === 'active';

  async function run(task: () => Promise<unknown>, message: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch {
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  return {
    account,
    types,
    busy,
    error,
    status,
    canSave,
    statusLabel: {
      off: 'Discord DMs are off.',
      testing: 'Sending a test message…',
      failed:
        'The test failed. Check that Groupi can message you on Discord, then retry.',
      active: 'Discord DMs are on.',
      paused:
        'Discord DMs paused. Check that Groupi can message you on Discord, then send a new test.',
    }[status],
    chooseAccount: setAccountDraft,
    toggleType(type: DiscordDmType) {
      setTypesDraft(
        types.includes(type)
          ? types.filter(item => item !== type)
          : [...types, type]
      );
    },
    connect: () =>
      run(actions.connect, 'Couldn’t link Discord. Please try again.'),
    disable: () =>
      run(async () => {
        await actions.disable();
        setAccountDraft(undefined);
        setTypesDraft(undefined);
      }, 'Couldn’t turn off Discord DMs. Please try again.'),
    submit: () =>
      run(async () => {
        if (!account || !types.length) return;
        const selection = { linkedAccountId: account.id, types };
        if (canSave) await actions.save(selection);
        else await actions.test(selection);
        setTypesDraft(undefined);
      }, 'Couldn’t update Discord notifications. Please try again.'),
  };
}
