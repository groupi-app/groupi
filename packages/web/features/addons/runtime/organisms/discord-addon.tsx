'use client';

import {
  createDiscordEventDraft,
  updateDiscordEventDraft,
  validateDiscordEventDraft,
  buildDiscordPublication,
  type DiscordEventDraft,
  type DiscordEventConfig,
} from '@groupi/shared/utils';

import { BUILTIN_COMPLETION } from '../../model/completion';

import { useState, useEffect, useCallback } from 'react';
import { useAction, useMutation, useQuery } from 'convex/react';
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

import { api } from '@/convex/_generated/api';

function getEventUrl(id: string) {
  return `${process.env.NEXT_PUBLIC_BASE_URL || 'https://www.groupi.gg'}/event/${id}`;
}
const discordQueries = api.discord.queries;
const discordActions = api.discord.actions;

// ===== Types =====

interface DiscordGuild {
  id: string;
  name: string;
  icon: string | null;
}

// ===== Server Picker (shared between create + manage) =====

function GuildIcon({ guild }: { guild: DiscordGuild }) {
  const iconUrl = guild.icon
    ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=32`
    : null;

  if (iconUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={iconUrl} alt='' className='size-8 rounded-full shrink-0' />
    );
  }

  return (
    <div className='size-8 rounded-full bg-bg-interactive flex items-center justify-center shrink-0'>
      <Icons.discord className='size-4 text-muted-foreground' />
    </div>
  );
}

function DiscordServerPicker({
  selectedGuildId,
  onSelect,
}: {
  selectedGuildId: string | null;
  onSelect: (guild: DiscordGuild) => void;
}) {
  const providers = useHasLinkedProviders();
  const fetchGuilds = useAction(discordActions.getAvailableGuilds);
  const [available, setAvailable] = useState<DiscordGuild[] | null>(null);
  const [invitable, setInvitable] = useState<DiscordGuild[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadGuilds = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await fetchGuilds({});
      setAvailable(result.available);
      setInvitable(result.invitable);
    } catch {
      setError('Failed to load Discord servers');
    } finally {
      setIsLoading(false);
    }
  }, [fetchGuilds]);

  useEffect(() => {
    if (providers?.discord) {
      loadGuilds();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providers?.discord]);

  if (!providers) {
    return (
      <p className='text-sm text-muted-foreground'>Loading account info...</p>
    );
  }

  if (!providers.discord) {
    return (
      <div className='space-y-2'>
        <p className='text-sm text-muted-foreground'>
          Link your Discord account to select a server.
        </p>
        <Button variant='outline' size='sm' asChild>
          <a href='/settings/account'>
            <Icons.discord className='size-4 mr-1.5' />
            Link Discord
          </a>
        </Button>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className='flex items-center gap-2 text-sm text-muted-foreground'>
        <Icons.spinner className='size-4 animate-spin' />
        Loading servers...
      </div>
    );
  }

  if (error) {
    return (
      <div className='space-y-2'>
        <p className='text-sm text-error'>{error}</p>
        <Button variant='outline' size='sm' onClick={loadGuilds}>
          Retry
        </Button>
      </div>
    );
  }

  const clientId = process.env.NEXT_PUBLIC_DISCORD_CLIENT_ID;

  if (!available || (available.length === 0 && invitable.length === 0)) {
    return (
      <div className='space-y-2'>
        <p className='text-sm text-muted-foreground'>
          No servers found. You need Manage Server permissions in a Discord
          server to add the bot.
        </p>
      </div>
    );
  }

  return (
    <div className='space-y-4'>
      {available.length > 0 && (
        <div className='space-y-2'>
          <label className='text-sm font-medium leading-none'>
            Select a Discord server
          </label>
          <div className='flex flex-col gap-1.5 max-h-60 overflow-y-auto'>
            {available.map(guild => {
              const isSelected = guild.id === selectedGuildId;

              return (
                <button
                  key={guild.id}
                  type='button'
                  onClick={() => onSelect(guild)}
                  className={cn(
                    'flex items-center gap-3 p-3 rounded-card text-left transition-colors duration-fast',
                    isSelected
                      ? 'bg-primary/10 ring-2 ring-primary/30'
                      : 'bg-muted hover:bg-muted/80'
                  )}
                >
                  <GuildIcon guild={guild} />
                  <span className='text-sm font-medium truncate'>
                    {guild.name}
                  </span>
                  {isSelected && (
                    <Icons.check className='size-4 text-primary ml-auto shrink-0' />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {invitable.length > 0 && (
        <div className='space-y-2'>
          <label className='text-sm font-medium leading-none text-muted-foreground'>
            {available.length > 0
              ? 'Add bot to more servers'
              : 'Add bot to a server'}
          </label>
          <div className='flex flex-col gap-1.5 max-h-60 overflow-y-auto'>
            {invitable.map(guild => {
              const inviteUrl = clientId
                ? `https://discord.com/api/oauth2/authorize?client_id=${clientId}&permissions=17600775979008&scope=bot&guild_id=${guild.id}&disable_guild_select=true`
                : null;

              return (
                <a
                  key={guild.id}
                  href={inviteUrl ?? '#'}
                  target='_blank'
                  rel='noopener noreferrer'
                  onClick={inviteUrl ? undefined : e => e.preventDefault()}
                  className={cn(
                    'flex items-center gap-3 p-3 rounded-card text-left transition-colors duration-fast',
                    inviteUrl
                      ? 'bg-muted/50 hover:bg-muted'
                      : 'bg-muted/30 opacity-60 cursor-not-allowed'
                  )}
                >
                  <GuildIcon guild={guild} />
                  <span className='text-sm font-medium truncate flex-1'>
                    {guild.name}
                  </span>
                  <span className='text-xs text-muted-foreground shrink-0'>
                    Add bot
                  </span>
                  <Icons.link className='size-3.5 text-muted-foreground shrink-0' />
                </a>
              );
            })}
          </div>
          {!clientId && (
            <p className='text-xs text-warning'>
              NEXT_PUBLIC_DISCORD_CLIENT_ID is not set. Restart your dev server
              after adding it to .env.local.
            </p>
          )}
          {clientId && (
            <p className='text-xs text-muted-foreground'>
              After adding the bot, click{' '}
              <button
                type='button'
                onClick={loadGuilds}
                className='underline hover:text-foreground'
              >
                refresh
              </button>{' '}
              to update the list.
            </p>
          )}
        </div>
      )}

      {available.length === 0 && invitable.length === 0 && (
        <p className='text-sm text-muted-foreground'>
          No servers found. You need Manage Server permissions in a Discord
          server to add the bot.
        </p>
      )}
    </div>
  );
}

// ===== Create Wizard Config =====

function DiscordRoles({
  draft,
  change,
}: {
  draft: DiscordEventDraft;
  change: (patch: Parameters<typeof updateDiscordEventDraft>[1]) => void;
}) {
  const listRoles = useAction(api.discord.admission.listRoles);
  const [roles, setRoles] = useState<{ id: string; name: string }[] | null>();
  const [attempt, retry] = useState(0);
  const { guildId, guildName, roleIds } = draft;
  useEffect(() => {
    let active = true;
    void listRoles({ guildId, guildName }).then(
      result => {
        if (active) setRoles(result);
      },
      () => {
        if (active) setRoles(null);
      }
    );
    return () => {
      active = false;
    };
  }, [guildId, guildName, listRoles, attempt]);
  if (roles === undefined) return <p>Loading roles…</p>;
  if (!roles)
    return (
      <Button
        type='button'
        variant='outline'
        onClick={() => retry(attempt + 1)}
      >
        Couldn’t load roles. Retry
      </Button>
    );
  return (
    <div className='space-y-2 max-h-60 overflow-y-auto'>
      <p>Members need any one selected role.</p>
      {!roles.length && <p>No roles available. Add a role in Discord first.</p>}
      {[
        ...roles,
        ...roleIds
          .filter(id => !roles.some(r => r.id === id))
          .map(id => ({ id, name: 'Unavailable role' })),
      ].map(role => (
        <label key={role.id} className='flex items-center gap-2'>
          <input
            type='checkbox'
            checked={roleIds.includes(role.id)}
            onChange={e =>
              change({
                roleIds: e.target.checked
                  ? [...roleIds, role.id]
                  : roleIds.filter(id => id !== role.id),
              })
            }
          />
          {role.name}
        </label>
      ))}
    </div>
  );
}

type SettingsConfig = DiscordEventConfig & {
  guildIcon?: string | null;
  confirmExpansion?: boolean;
};
type PreviewEvent = Parameters<typeof buildDiscordPublication>[0];

function DiscordSettings({
  initial,
  previous,
  event,
  onChange,
  onSave,
  isSaving,
}: {
  initial?: SettingsConfig;
  previous?: SettingsConfig;
  event: PreviewEvent;
  onChange?: (config: SettingsConfig) => void;
  onSave?: (config: SettingsConfig) => void;
  isSaving?: boolean;
}) {
  const [draft, setDraft] = useState(() =>
    createDiscordEventDraft(initial?.guildId ? initial : undefined)
  );
  const [icon, setIcon] = useState(initial?.guildIcon);
  const [confirmed, setConfirmed] = useState(
    initial?.confirmExpansion
      ? validateDiscordEventDraft(draft, previous).confirmation?.key
      : undefined
  );
  const result = validateDiscordEventDraft(draft, previous, confirmed);
  function commit(next: DiscordEventDraft, key?: string, guildIcon = icon) {
    setDraft(next);
    setConfirmed(key);
    setIcon(guildIcon);
    const checked = validateDiscordEventDraft(next, previous, key);
    onChange?.(
      checked.config
        ? {
            ...checked.config,
            ...(guildIcon !== undefined ? { guildIcon } : {}),
            ...(key ? { confirmExpansion: true } : {}),
          }
        : { guildId: '', guildName: '' }
    );
  }
  function change(patch: Parameters<typeof updateDiscordEventDraft>[1]) {
    commit(updateDiscordEventDraft(draft, patch));
  }
  const preview = buildDiscordPublication(event, draft);
  function choice(label: string, selected: boolean, select: () => void) {
    return (
      <Button
        type='button'
        size='sm'
        aria-pressed={selected}
        variant={selected ? 'default' : 'outline'}
        onClick={select}
      >
        {label}
      </Button>
    );
  }
  return (
    <div className='space-y-4 text-sm'>
      <DiscordServerPicker
        selectedGuildId={draft.guildId}
        onSelect={guild =>
          commit(
            updateDiscordEventDraft(draft, {
              guildId: guild.id,
              guildName: guild.name,
            }),
            undefined,
            guild.icon
          )
        }
      />
      {draft.guildId && (
        <>
          <p className='font-medium'>{draft.guildName}</p>
          {previous && previous.guildId !== draft.guildId && (
            <p className='text-warning'>
              Changing servers removes the old Discord event and clears its
              roles.
            </p>
          )}
          <label className='flex items-center gap-2'>
            <Switch
              checked={draft.admissionEnabled}
              onCheckedChange={admissionEnabled =>
                change(
                  !admissionEnabled && !draft.roleIds.length
                    ? { admissionEnabled, audience: 'all' }
                    : { admissionEnabled }
                )
              }
            />
            Allow admission through Discord
          </label>
          {draft.admissionEnabled && (
            <>
              <div className='flex flex-wrap gap-2'>
                {choice('All server members', draft.audience === 'all', () =>
                  change({ audience: 'all' })
                )}
                {choice('Selected roles', draft.audience === 'selected', () =>
                  change({ audience: 'selected' })
                )}
              </div>
              {draft.audience === 'selected' && (
                <DiscordRoles
                  key={draft.guildId}
                  draft={draft}
                  change={change}
                />
              )}
              <div className='flex flex-wrap gap-2'>
                {choice('Join directly', draft.admissionMode === 'direct', () =>
                  change({ admissionMode: 'direct' })
                )}
                {choice(
                  'Require approval',
                  draft.admissionMode === 'approval',
                  () => change({ admissionMode: 'approval' })
                )}
              </div>
            </>
          )}
          <p className='font-medium'>Discord announcement</p>
          <div className='flex flex-wrap gap-2'>
            {choice(
              'Limited details',
              draft.publicationMode === 'limited',
              () => change({ publicationMode: 'limited' })
            )}
            {choice('Full details', draft.publicationMode === 'full', () =>
              change({ publicationMode: 'full' })
            )}
          </div>
          {draft.publicationMode === 'full' && (
            <p className='text-warning'>
              Everyone in the server can see the description and location, even
              if only certain members can join.
            </p>
          )}
          <div
            className='rounded-card bg-muted p-3 space-y-1 break-words'
            aria-live='polite'
          >
            <p className='font-semibold'>{preview.name}</p>
            <p>
              {preview.chosenDateTime
                ? new Date(preview.chosenDateTime).toLocaleString()
                : 'Share the Groupi link now. Discord publishes when the date is final.'}
              {preview.chosenEndDateTime &&
                ' – ' + new Date(preview.chosenEndDateTime).toLocaleString()}
            </p>
            <p className='whitespace-pre-wrap'>{preview.description}</p>
            <p>{preview.location}</p>
          </div>
          <p className='text-muted-foreground'>
            Interested on Discord doesn’t join the Event or RSVP in Groupi.
          </p>
          {result.error && <p role='alert'>{result.error}</p>}
          {result.confirmation && (
            <div className='space-y-2'>
              <p>{result.confirmation.message}</p>
              <Button
                type='button'
                onClick={() => commit(draft, result.confirmation?.key)}
              >
                Confirm access
              </Button>
            </div>
          )}
          {onSave && (
            <Button
              type='button'
              disabled={!result.config || isSaving}
              onClick={() =>
                result.config &&
                onSave({
                  ...result.config,
                  ...(icon !== undefined ? { guildIcon: icon } : {}),
                  ...(confirmed ? { confirmExpansion: true } : {}),
                })
              }
            >
              Save Changes
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function DiscordCreateConfig({ formState, setFormState }: AddonConfigProps) {
  const date =
    formState.dateType === 'single' ? formState.singleDateTime : undefined;
  return (
    <DiscordSettings
      initial={formState.addonConfigs?.discord as SettingsConfig | undefined}
      event={{
        title: formState.title ?? '',
        description: formState.description,
        location: formState.location,
        chosenDateTime: date ? Date.parse(date.startDateTime) : undefined,
        chosenEndDateTime: date?.endDateTime
          ? Date.parse(date.endDateTime)
          : undefined,
        eventUrl: getEventUrl('[event-link]'),
      }}
      onChange={discord =>
        setFormState({
          ...formState,
          addonConfigs: { ...formState.addonConfigs, discord },
        })
      }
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
          <div className='flex items-center justify-center size-9 rounded-card bg-primary/10 shrink-0'>
            <Icons.discord className='size-5 text-primary' />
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
        <div className='flex items-center justify-center size-9 rounded-card bg-primary/10 shrink-0'>
          <Icons.discord className='size-5 text-primary' />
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

function DiscordSync({ eventId }: { eventId: ManageConfigProps['eventId'] }) {
  const info = useQuery(discordQueries.getDiscordEventInfo, { eventId });
  const source = useQuery(api.discord.admission.sources, { eventId });
  const retry = useMutation(api.discord.mutations.retryDiscordSync);
  const reconnect = useAction(api.discord.admission.reconnect);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function run(operation: () => Promise<unknown>) {
    setBusy(true);
    setMessage('');
    try {
      await operation();
    } catch {
      setMessage(
        'Check that the bot is installed and has permission to manage events, then try again.'
      );
    } finally {
      setBusy(false);
    }
  }
  if (!info && !source?.suspension) return null;
  return (
    <div className='px-4 pb-3 space-y-2 text-sm' aria-live='polite'>
      {info && (
        <p>
          Discord ·{' '}
          {
            {
              waiting: 'Waiting for a date',
              syncing: 'Syncing…',
              synced: 'Synced',
              retrying: 'Retrying automatically',
              failed: 'Sync failed',
            }[info.status]
          }
        </p>
      )}
      {info?.error && (
        <p className='text-warning'>
          {info.error} Old details may still be visible on Discord.
        </p>
      )}
      {info?.status === 'failed' && (
        <Button
          type='button'
          size='sm'
          disabled={busy}
          onClick={() => run(() => retry({ eventId }))}
        >
          Retry sync
        </Button>
      )}
      {source?.suspension === 'roles' && (
        <p role='alert'>
          Admission paused. Replace the deleted roles or explicitly choose all
          server members.
        </p>
      )}
      {source?.suspension === 'bot' && (
        <>
          <p>
            Admission paused. Add the bot back to the saved server, then
            reconnect.
          </p>
          <Button
            type='button'
            size='sm'
            disabled={busy}
            onClick={() => run(() => reconnect({ eventId }))}
          >
            Reconnect
          </Button>
        </>
      )}
      {message && <p role='alert'>{message}</p>}
    </div>
  );
}

function DiscordManageConfig({
  config,
  event,
  eventId,
  onSave,
  onDisable,
  isSaving,
  persistedConfig,
  disabledConfig,
}: ManageConfigProps) {
  const [expanded, setExpanded] = useState(false);
  const [pending, setPending] = useState(false);
  const isOn = !!config || pending;
  const previous = (
    persistedConfig === undefined ? config : persistedConfig
  ) as SettingsConfig | null;
  async function handleToggle(checked: boolean) {
    if (!checked && config && (await onDisable()) === false) return;
    setPending(checked);
    setExpanded(checked);
  }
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
      <DiscordSync eventId={eventId} />
      <Collapsible open={isOn && expanded}>
        <CollapsibleContent>
          <div className='px-4 pb-4'>
            <DiscordSettings
              initial={
                ((config ?? disabledConfig) as SettingsConfig) ?? undefined
              }
              previous={previous ?? undefined}
              event={{
                ...event,
                title: event?.title ?? '',
                eventUrl: getEventUrl(eventId),
              }}
              isSaving={isSaving}
              onSave={async next => {
                if ((await onSave(next)) !== false) {
                  setPending(false);
                  setExpanded(false);
                }
              }}
            />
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
