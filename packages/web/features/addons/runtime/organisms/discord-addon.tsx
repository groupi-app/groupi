'use client';

import { Save as ActionSave } from 'lucide-react';
import { BUILTIN_COMPLETION } from '../../model/completion';

import { useState } from 'react';
import { useQuery } from 'convex/react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import { Icons } from '@/components/icons';
import { cn } from '@/lib/utils';
import {
  type AddonConfigProps,
  type EventCardProps,
  type ManageConfigProps,
  type AddonDefinition,
} from '../../model/types';
import { useHasLinkedProviders } from '@/hooks/convex/use-accounts';
import { DiscordServerPicker, type DiscordGuild } from '@/features/discord';

import { api } from '@/convex/_generated/api';

const discordQueries = api.discord.queries;

function EventDiscordServerPicker({
  selectedGuildId,
  onSelect,
}: {
  selectedGuildId: string | null;
  onSelect: (guild: DiscordGuild) => void;
}) {
  const providers = useHasLinkedProviders();
  return (
    <DiscordServerPicker
      linked={providers?.discord}
      selectedGuildId={selectedGuildId}
      onSelect={onSelect}
    />
  );
}

// ===== Create Wizard Config =====

function DiscordCreateConfig({ formState, setFormState }: AddonConfigProps) {
  const config = formState.addonConfigs?.['discord'] as
    | { guildId: string; guildName: string }
    | undefined;

  const handleSelect = (guild: DiscordGuild) => {
    setFormState({
      ...formState,
      addonConfigs: {
        ...formState.addonConfigs,
        discord: { guildId: guild.id, guildName: guild.name },
      },
    });
  };

  return (
    <EventDiscordServerPicker
      selectedGuildId={config?.guildId ?? null}
      onSelect={handleSelect}
    />
  );
}

// ===== Event Page Card =====

function DiscordEventCard({ eventId, chosenDateTime }: EventCardProps) {
  const discordInfo = useQuery(discordQueries.getDiscordEventInfo, {
    eventId,
  });

  if (discordInfo === undefined) {
    return (
      <Card className='rounded-card p-4 w-fit'>
        <div className='flex items-center gap-3'>
          <div className='flex items-center justify-center size-9 rounded-card bg-[#5865F2]/10 shrink-0'>
            <Icons.discord className='size-5 text-[#5865F2]' />
          </div>
          <div>
            <p className='font-medium'>Discord Event</p>
            <p className='text-sm text-muted-foreground'>Loading...</p>
          </div>
        </div>
      </Card>
    );
  }

  const hasDiscordEvent =
    discordInfo !== null && discordInfo.discordEventId !== null;
  const hasError = discordInfo !== null && discordInfo.error !== null;
  const discordEventUrl = hasDiscordEvent
    ? `https://discord.com/events/${discordInfo.guildId}/${discordInfo.discordEventId}`
    : null;

  return (
    <Card className='rounded-card p-4 w-fit'>
      <div className='flex items-center gap-3'>
        <div className='flex items-center justify-center size-9 rounded-card bg-[#5865F2]/10 shrink-0'>
          <Icons.discord className='size-5 text-[#5865F2]' />
        </div>
        <div>
          <p className='font-medium'>Discord Event</p>
          {hasDiscordEvent ? (
            <p className='text-sm text-muted-foreground'>
              {discordInfo.guildName ?? 'Discord server'}
            </p>
          ) : hasError ? (
            <p className='text-sm text-error'>Failed: {discordInfo.error}</p>
          ) : !chosenDateTime ? (
            <p className='text-sm text-muted-foreground'>
              Pending — set a date to create Discord event
            </p>
          ) : (
            <p className='text-sm text-muted-foreground'>Syncing...</p>
          )}
        </div>
        {discordEventUrl && (
          <Button variant='outline' size='sm' asChild className='shrink-0'>
            <a href={discordEventUrl} target='_blank' rel='noopener noreferrer'>
              Open in Discord
            </a>
          </Button>
        )}
      </div>
    </Card>
  );
}

// ===== Manage Page Config =====

function DiscordManageConfig({
  config,
  onDraftChange,
  onSave,
  onDisable,
  isSaving,
}: ManageConfigProps) {
  const currentGuildId = (config?.guildId as string) ?? null;
  const currentGuildName = (config?.guildName as string) ?? '';
  const [selectedGuildId, setSelectedGuildId] = useState<string | null>(
    currentGuildId
  );
  const [selectedGuildName, setSelectedGuildName] = useState(currentGuildName);
  const enabled = config !== null;
  const [pendingEnable, setPendingEnable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const isOn = enabled || pendingEnable;

  const handleToggle = async (checked: boolean) => {
    if (!checked) {
      setExpanded(false);
      setPendingEnable(false);
      await onDisable();
    } else if (selectedGuildId && selectedGuildName) {
      await onSave({ guildId: selectedGuildId, guildName: selectedGuildName });
      setExpanded(true);
    } else {
      setPendingEnable(true);
      setExpanded(true);
    }
  };

  const handleSelect = (guild: DiscordGuild) => {
    setSelectedGuildId(guild.id);
    setSelectedGuildName(guild.name);
    onDraftChange?.({ guildId: guild.id, guildName: guild.name });
  };

  const handleSave = async () => {
    if (!selectedGuildId || !selectedGuildName) return;
    if (
      (await onSave({
        guildId: selectedGuildId,
        guildName: selectedGuildName,
      })) === false
    )
      return;
    setPendingEnable(false);
  };

  const hasChanges =
    selectedGuildId !== currentGuildId ||
    selectedGuildName !== currentGuildName;

  return (
    <Card
      className={cn(
        'transition-all duration-normal',
        isOn && 'ring-2 ring-primary/30'
      )}
    >
      <div className='flex items-center gap-3 p-4'>
        <div className='flex size-10 shrink-0 items-center justify-center rounded-button bg-muted'>
          <Icons.discord className='size-5 text-muted-foreground' />
        </div>
        <div className='flex-1 min-w-0'>
          <p className='text-sm font-medium leading-none'>Discord Event</p>
          <p className='text-sm text-muted-foreground mt-1'>
            Create a synced event in your Discord server
          </p>
        </div>
        {isOn && (
          <button
            type='button'
            onClick={() => setExpanded(prev => !prev)}
            className='shrink-0 p-1 rounded-md hover:bg-muted transition-colors duration-fast'
            aria-label={expanded ? 'Collapse settings' : 'Expand settings'}
          >
            <Icons.down
              className={cn(
                'size-4 text-muted-foreground transition-transform duration-normal',
                expanded && 'rotate-180'
              )}
            />
          </button>
        )}
        <Switch
          checked={isOn}
          onCheckedChange={handleToggle}
          disabled={isSaving}
          data-test='addon-toggle-discord'
        />
      </div>
      <Collapsible open={isOn && expanded}>
        <CollapsibleContent>
          <div className='px-4 pb-4 pt-0 space-y-3'>
            <EventDiscordServerPicker
              selectedGuildId={selectedGuildId}
              onSelect={handleSelect}
            />
            {hasChanges && selectedGuildId && currentGuildId && (
              <>
                <p className='text-sm text-warning'>
                  Changing servers will delete the existing Discord event and
                  create a new one.
                </p>
                <Button
                  icon={<ActionSave aria-hidden='true' className='size-4' />}
                  type='button'
                  size='sm'
                  onClick={handleSave}
                  disabled={isSaving}
                  isLoading={isSaving}
                >
                  Save Changes
                </Button>
              </>
            )}
            {!onDraftChange &&
              (hasChanges || pendingEnable) &&
              selectedGuildId &&
              !currentGuildId && (
                <Button
                  icon={<ActionSave aria-hidden='true' className='size-4' />}
                  type='button'
                  size='sm'
                  onClick={handleSave}
                  disabled={isSaving}
                  isLoading={isSaving}
                >
                  Save
                </Button>
              )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

// ===== Definition =====

export const discordAddon: AddonDefinition = {
  ...BUILTIN_COMPLETION['discord'],
  description: 'Create a synced event in your Discord server',
  iconName: 'discord',
  author: { name: 'Groupi' },

  // Create wizard
  CreateConfigComponent: DiscordCreateConfig,
  isEnabled: formState => formState.addonConfigs?.['discord'] !== undefined,
  onEnable: formState => ({
    addonConfigs: {
      ...formState.addonConfigs,
      discord: { guildId: '', guildName: '' },
    },
  }),
  onDisable: formState => {
    const rest = { ...formState.addonConfigs };
    delete rest['discord'];
    return { addonConfigs: rest };
  },
  getConfigFromFormState: formState => {
    const config = formState.addonConfigs?.['discord'];
    if (!config) return null;
    const guildId = config.guildId as string | undefined;
    if (!guildId) return null;
    return config;
  },

  // Event page
  EventCardComponent: DiscordEventCard,

  // Manage page
  ManageConfigComponent: DiscordManageConfig,

  // No dedicated page needed — the event card has the link
  supportsOptOut: false,
};
