import { useState, useCallback, useEffect } from 'react';
import { router } from 'expo-router';
import { View, Pressable } from 'react-native';
import { useAction, useMutation, useQuery } from 'convex/react';
import { api } from 'convex/_generated/api';
import type { Id } from 'convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { Ionicons } from '@expo/vector-icons';
import { useCSSVariable } from 'uniwind';
import * as WebBrowser from 'expo-web-browser';
import { getPublicBaseUrl } from '@/lib/public-urls';
import {
  createDiscordEventDraft,
  updateDiscordEventDraft,
  validateDiscordEventDraft,
  buildDiscordPublication,
  type DiscordEventDraft,
  type DiscordEventConfig,
} from '@groupi/shared/utils';
export interface DiscordEdit {
  eventId: Id<'events'>;
  event: PreviewEvent;
  previous?: SettingsConfig;
  saved?: SettingsConfig;
}
interface Guild {
  id: string;
  name: string;
  icon: string | null;
  botInstalled: boolean;
}

function DiscordServerPicker({
  selectedGuildId,
  onSelect,
}: {
  selectedGuildId: string;
  onSelect: (guild: Guild) => void;
}) {
  const primaryColor = String(
    useCSSVariable('--color-primary') ?? 'transparent'
  );
  const [guilds, setGuilds] = useState<Guild[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const getGuilds = useAction(api.discord.actions.getAvailableGuilds);

  const fetchGuilds = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await getGuilds({});
      setGuilds([
        ...result.available.map(guild => ({ ...guild, botInstalled: true })),
        ...result.invitable.map(guild => ({
          ...guild,
          botInstalled: false,
        })),
      ]);
    } catch {
      setError(
        'Failed to load Discord servers. Make sure your account is linked.'
      );
    } finally {
      setLoading(false);
    }
  }, [getGuilds]);

  useEffect(() => {
    void fetchGuilds();
  }, [fetchGuilds]);

  if (loading || (!guilds && !error)) {
    return (
      <View className='items-center py-4'>
        <Text className='text-sm text-muted-foreground'>
          Loading Discord servers...
        </Text>
      </View>
    );
  }

  if (error) {
    return (
      <View className='items-center gap-2 py-4'>
        <Text className='text-sm text-text-error'>{error}</Text>
        <Button variant='outline' size='sm' onPress={fetchGuilds}>
          Retry
        </Button>
      </View>
    );
  }

  const withBot = guilds?.filter(g => g.botInstalled) ?? [];
  const withoutBot = guilds?.filter(g => !g.botInstalled) ?? [];

  if (withBot.length === 0 && withoutBot.length === 0) {
    return (
      <View className='items-center py-4'>
        <Text className='text-sm text-muted-foreground'>
          No Discord servers found. Link your Discord account first.
        </Text>
        <Button
          variant='outline'
          onPress={() => router.push('/settings/account')}
        >
          Link Discord
        </Button>
        <Button variant='outline' onPress={fetchGuilds}>
          Refresh servers
        </Button>
      </View>
    );
  }

  return (
    <View className='gap-3'>
      {withBot.length > 0 ? (
        <View className='gap-2'>
          <Text className='text-sm font-medium text-foreground'>
            Select a server
          </Text>
          {withBot.map(guild => {
            const isSelected = selectedGuildId === guild.id;
            return (
              <Pressable
                key={guild.id}
                accessibilityLabel={guild.name}
                accessibilityRole='button'
                accessibilityState={{ selected: isSelected }}
                onPress={() => onSelect(guild)}
                className={cn(
                  'flex-row items-center gap-3 rounded-input border-2 px-3 py-2.5',
                  isSelected ? 'border-primary bg-primary/5' : 'border-border'
                )}
              >
                <Text className='flex-1 text-sm text-foreground'>
                  {guild.name}
                </Text>
                {isSelected ? (
                  <Ionicons
                    name='checkmark-circle'
                    size={20}
                    color={primaryColor}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {withoutBot.length > 0 ? (
        <View className='gap-2'>
          <Text className='text-sm font-medium text-muted-foreground'>
            Add bot to more servers
          </Text>
          {withoutBot.map(guild => (
            <View
              key={guild.id}
              className='flex-row items-center gap-3 rounded-input border border-border px-3 py-2.5 opacity-60'
            >
              <Text className='flex-1 text-sm text-muted-foreground'>
                {guild.name}
              </Text>
              <Button
                variant='outline'
                size='sm'
                onPress={() =>
                  void WebBrowser.openBrowserAsync(
                    process.env.EXPO_PUBLIC_DISCORD_CLIENT_ID
                      ? `https://discord.com/api/oauth2/authorize?client_id=${process.env.EXPO_PUBLIC_DISCORD_CLIENT_ID}&permissions=17600775979008&scope=bot&guild_id=${guild.id}&disable_guild_select=true`
                      : getPublicBaseUrl() + '/create'
                  )
                }
              >
                {process.env.EXPO_PUBLIC_DISCORD_CLIENT_ID
                  ? 'Add bot'
                  : 'Set up on web'}
              </Button>
            </View>
          ))}
        </View>
      ) : null}

      <Button variant='outline' size='sm' onPress={fetchGuilds}>
        Refresh
      </Button>
    </View>
  );
}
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
  if (roles === undefined) return <Text>Loading roles…</Text>;
  if (!roles)
    return (
      <Button variant='outline' onPress={() => retry(attempt + 1)}>
        Couldn’t load roles. Retry
      </Button>
    );

  return (
    <View className='gap-2'>
      <Text>Members need any one selected role.</Text>
      {!roles.length && (
        <Text>No roles available. Add a role in Discord first.</Text>
      )}
      {[
        ...roles,
        ...roleIds
          .filter(id => !roles.some(r => r.id === id))
          .map(id => ({ id, name: 'Unavailable role' })),
      ].map(role => {
        const checked = roleIds.includes(role.id);
        return (
          <Pressable
            key={role.id}
            accessibilityRole='checkbox'
            accessibilityLabel={role.name}
            accessibilityState={{ checked }}
            className='rounded-input bg-muted p-3'
            onPress={() =>
              change({
                roleIds: checked
                  ? roleIds.filter(id => id !== role.id)
                  : [...roleIds, role.id],
              })
            }
          >
            <Text>
              {checked ? '✓ ' : ''}
              {role.name}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
type SettingsConfig = DiscordEventConfig & {
  guildIcon?: string | null;
  confirmExpansion?: boolean;
};
type PreviewEvent = Parameters<typeof buildDiscordPublication>[0];

export function DiscordConfig({
  initial,
  previous,
  event,
  onChange,
}: {
  initial?: SettingsConfig;
  previous?: SettingsConfig;
  event: PreviewEvent;
  onChange: (config: SettingsConfig) => void;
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
    onChange(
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
        size='sm'
        accessibilityLabel={label}
        accessibilityState={{ selected }}
        variant={selected ? 'default' : 'outline'}
        onPress={select}
      >
        {label}
      </Button>
    );
  }
  return (
    <View className='gap-4'>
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
      {!!draft.guildId && (
        <>
          <Text className='font-medium'>{draft.guildName}</Text>
          {previous && previous.guildId !== draft.guildId && (
            <Text className='text-text-warning'>
              Changing servers removes the old Discord event and clears its
              roles.
            </Text>
          )}
          <View className='flex-row items-center gap-2'>
            <Switch
              accessibilityLabel='Allow admission through Discord'
              checked={draft.admissionEnabled}
              onCheckedChange={admissionEnabled =>
                change(
                  !admissionEnabled && !draft.roleIds.length
                    ? { admissionEnabled, audience: 'all' }
                    : { admissionEnabled }
                )
              }
            />
            <Text>Allow admission through Discord</Text>
          </View>
          {draft.admissionEnabled && (
            <>
              <View className='flex-row flex-wrap gap-2'>
                {choice('All server members', draft.audience === 'all', () =>
                  change({ audience: 'all' })
                )}
                {choice('Selected roles', draft.audience === 'selected', () =>
                  change({ audience: 'selected' })
                )}
              </View>
              {draft.audience === 'selected' && (
                <DiscordRoles
                  key={draft.guildId}
                  draft={draft}
                  change={change}
                />
              )}
              <View className='flex-row flex-wrap gap-2'>
                {choice('Join directly', draft.admissionMode === 'direct', () =>
                  change({ admissionMode: 'direct' })
                )}
                {choice(
                  'Require approval',
                  draft.admissionMode === 'approval',
                  () => change({ admissionMode: 'approval' })
                )}
              </View>
            </>
          )}
          <Text className='font-medium'>Discord announcement</Text>
          <View className='flex-row flex-wrap gap-2'>
            {choice(
              'Limited details',
              draft.publicationMode === 'limited',
              () => change({ publicationMode: 'limited' })
            )}
            {choice('Full details', draft.publicationMode === 'full', () =>
              change({ publicationMode: 'full' })
            )}
          </View>
          {draft.publicationMode === 'full' && (
            <Text className='text-text-warning'>
              Everyone in the server can see the description and location, even
              if only certain members can join.
            </Text>
          )}
          <View
            className='rounded-card bg-muted p-3 gap-1'
            accessibilityLiveRegion='polite'
          >
            <Text className='font-semibold'>{preview.name}</Text>
            <Text>
              {preview.chosenDateTime
                ? new Date(preview.chosenDateTime).toLocaleString()
                : 'Share the Groupi link now. Discord publishes when the date is final.'}
              {preview.chosenEndDateTime &&
                ' – ' + new Date(preview.chosenEndDateTime).toLocaleString()}
            </Text>
            <Text>{preview.description}</Text>
            <Text>{preview.location}</Text>
          </View>
          <Text className='text-muted-foreground'>
            Interested on Discord doesn’t join the Event or RSVP in Groupi.
          </Text>
          {result.error && (
            <Text accessibilityRole='alert'>{result.error}</Text>
          )}
          {result.confirmation && (
            <View className='gap-2'>
              <Text>{result.confirmation.message}</Text>
              <Button
                accessibilityLabel='Confirm access'
                onPress={() => commit(draft, result.confirmation?.key)}
              >
                Confirm access
              </Button>
            </View>
          )}
        </>
      )}
    </View>
  );
}

export function DiscordSync({ eventId }: { eventId: Id<'events'> }) {
  const info = useQuery(api.discord.queries.getDiscordEventInfo, { eventId });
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
    <View className='gap-2' accessibilityLiveRegion='polite'>
      {info && (
        <Text>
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
        </Text>
      )}
      {info?.error && (
        <Text className='text-text-warning'>
          {info.error} Old details may still be visible on Discord.
        </Text>
      )}
      {info?.status === 'failed' && (
        <Button
          size='sm'
          disabled={busy}
          onPress={() => run(() => retry({ eventId }))}
        >
          Retry sync
        </Button>
      )}
      {source?.suspension === 'roles' && (
        <Text accessibilityRole='alert'>
          Admission paused. Replace the deleted roles or explicitly choose all
          server members.
        </Text>
      )}
      {source?.suspension === 'bot' && (
        <>
          <Text>
            Admission paused. Add the bot back to the saved server, then
            reconnect.
          </Text>
          <Button
            size='sm'
            disabled={busy}
            onPress={() => run(() => reconnect({ eventId }))}
          >
            Reconnect
          </Button>
        </>
      )}
      {message && <Text accessibilityRole='alert'>{message}</Text>}
    </View>
  );
}
