import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { useAction, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { api } from 'convex/_generated/api';
import { authClient } from '@/lib/auth-client';
import { getNativeAuthCallbackPath } from '@/lib/native-auth';
import type { Id } from 'convex/_generated/dataModel';
import {
  useGroupDiscordSettings,
  useGroupDiscordConnection,
} from '@/hooks/use-group-discord';
import { Text } from '@/components/ui/text';
import { Button } from '@/components/ui/button';
export function GroupDiscordSettings({ groupId }: { groupId: Id<'groups'> }) {
  const providers = useQuery(api.accounts.queries.hasLinkedProvider, {});
  const form = useGroupDiscordSettings(
    { groupId },
    { refreshMetadataOnMount: providers?.discord === true }
  );
  if (form.connection === undefined)
    return <Text>Loading Discord connection…</Text>;
  if (form.connection && form.connection.status !== 'disabled')
    return (
      <View className='gap-3 rounded-card border border-border p-3'>
        <Text accessibilityRole='header'>Group Discord connection</Text>
        <Text>{form.connection.guildName}</Text>
        <Text>Status: {form.connection.status}.</Text>
        <Text>
          Mode:{' '}
          {form.connection.mode === 'role'
            ? 'Group role'
            : 'Server membership only'}
          .
        </Text>
        {form.connection.handedBackRoleIds?.length ? (
          <Text>Retired roles are managed by Discord staff.</Text>
        ) : null}
        {form.connection.roleId && (
          <Text>
            Dedicated role: {form.connection.roleName ?? 'Group role'}.
          </Text>
        )}
        {form.connection.landingChannelId && (
          <SavedLandingChannel
            groupId={groupId}
            guildId={form.connection.guildId}
            channelId={form.connection.landingChannelId}
            linked={providers?.discord === true}
          />
        )}
        {form.connection.synchronizationError && (
          <Text accessibilityLiveRegion='polite'>
            {form.connection.synchronizationError}
          </Text>
        )}
        {form.connection.status === 'blocked' && (
          <Text>
            {form.connection.mode === 'membership'
              ? 'Setup needs attention. Check that the Groupi bot is installed with Kick Members and Ban Members permissions, and its role is above enrolled members.'
              : 'Setup needs attention. Check that the Groupi bot is installed and can manage the selected role.'}{' '}
            {form.connection.error}
          </Text>
        )}
        {form.connection.status === 'pending' && (
          <Text accessibilityLiveRegion='polite'>
            Discord setup is in progress.
          </Text>
        )}
        <Text>
          Disabling hands retained roles and server membership to Discord staff.
          Pending removals still run. No server or bot is deleted. To change
          server or mode, disable first; members must freshly Connect afterward.
        </Text>
        <Button
          accessibilityRole='checkbox'
          accessibilityState={{ checked: form.handbackConfirmed }}
          onPress={() => form.setHandbackConfirmed(!form.handbackConfirmed)}
        >
          I understand Discord handback
        </Button>
        <Button
          disabled={form.busy || !form.handbackConfirmed}
          onPress={() => void form.disable()}
        >
          Disable Discord connection
        </Button>
        {form.error && <Text accessibilityRole='alert'>{form.error}</Text>}
      </View>
    );
  if (!providers)
    return (
      <Text accessibilityLiveRegion='polite'>Checking Discord account…</Text>
    );
  if (!providers.discord) return <LinkDiscordAccount groupId={groupId} />;
  return <DiscordSetup groupId={groupId} form={form} />;
}

function LinkDiscordAccount({ groupId }: { groupId: Id<'groups'> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function link() {
    setBusy(true);
    setError('');
    try {
      const result = await authClient.linkSocial({
        provider: 'discord',
        scopes: ['identify', 'guilds'],
        callbackURL: getNativeAuthCallbackPath(
          `/groups/${encodeURIComponent(groupId)}/settings/addons`
        ),
      });
      if (result.error)
        throw new Error(result.error.message || 'Could not link Discord.');
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Could not link Discord.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View className='gap-3 rounded-card border border-border p-4'>
      <Text className='text-muted-foreground'>
        Link your Discord account to choose a server you manage.
      </Text>
      <Button disabled={busy} isLoading={busy} onPress={() => void link()}>
        Link Discord
      </Button>
      {error ? <Text accessibilityRole='alert'>{error}</Text> : null}
    </View>
  );
}

type Guilds = FunctionReturnType<typeof api.discord.actions.getAvailableGuilds>;
type SetupOptions = FunctionReturnType<
  typeof api.groupDiscord.actions.listSetupOptions
>;
type ConnectionForm = ReturnType<typeof useGroupDiscordSettings>;

function DiscordSetup({
  groupId,
  form,
}: {
  groupId: Id<'groups'>;
  form: ConnectionForm;
}) {
  const getGuilds = useAction(api.discord.actions.getAvailableGuilds);
  const [selected, setSelected] = useState<string | null>(null);
  const [guilds, setGuilds] = useState<Guilds>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setGuilds(await getGuilds({}));
    } catch {
      setError('Could not load Discord servers. Try again.');
    } finally {
      setLoading(false);
    }
  }, [getGuilds]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selection = (guilds?.available ?? []).find(
    guild => guild.id === selected
  );
  const clientId = process.env.EXPO_PUBLIC_DISCORD_CLIENT_ID;
  const permissions = form.mode === 'role' ? '268435585' : '135';
  async function installBot(guildId: string) {
    if (!clientId) return;
    const url = `https://discord.com/api/oauth2/authorize?client_id=${encodeURIComponent(clientId)}&permissions=${permissions}&scope=bot&guild_id=${encodeURIComponent(guildId)}&disable_guild_select=true`;
    try {
      await Linking.openURL(url);
    } catch {
      setError('Could not open Discord.');
    }
  }

  return (
    <View className='gap-4 rounded-card border border-border p-4'>
      <Text accessibilityRole='header' className='text-base font-semibold'>
        Choose a server
      </Text>
      {loading ? (
        <Text accessibilityLiveRegion='polite'>Loading Discord servers…</Text>
      ) : error ? (
        <Text accessibilityRole='alert'>{error}</Text>
      ) : !guilds?.available.length ? (
        <Text className='text-muted-foreground'>
          No connected servers found. Add the bot to a server you manage and
          refresh.
        </Text>
      ) : null}
      {guilds?.available.map(guild => (
        <Choice
          key={guild.id}
          label={guild.name}
          accessibilityLabel={`Choose ${guild.name}`}
          selected={selection?.id === guild.id}
          disabled={form.busy}
          onPress={() => {
            if (guild.id !== form.guildId) {
              form.setGuildId(guild.id);
              form.setLandingChannelId('');
              form.setRoleId('');
            }
            setSelected(guild.id);
          }}
        />
      ))}
      {guilds?.invitable.map(guild =>
        clientId ? (
          <Button
            key={guild.id}
            variant='outline'
            onPress={() => void installBot(guild.id)}
          >
            {`Add bot to ${guild.name}`}
          </Button>
        ) : (
          <Text key={guild.id} className='text-muted-foreground'>
            Add the Groupi bot to {guild.name} in Discord, then refresh.
          </Text>
        )
      )}
      <Button
        variant='outline'
        size='sm'
        disabled={loading || form.busy}
        onPress={() => void refresh()}
      >
        {error ? 'Retry' : 'Refresh servers'}
      </Button>
      {selection ? (
        <>
          <Text accessibilityRole='header' className='text-base font-semibold'>
            Connection mode
          </Text>
          {(['role', 'membership'] as const).map(mode => (
            <Choice
              key={mode}
              label={mode === 'role' ? 'Group role' : 'Server membership only'}
              selected={form.mode === mode}
              disabled={form.busy}
              onPress={() => form.setMode(mode)}
            />
          ))}
          <Text className='text-sm text-muted-foreground'>
            {form.mode === 'role'
              ? 'When access ends, only the Group role is removed. Server membership remains.'
              : 'When access ends, Groupi may remove or ban enrolled members. This mode requires an exclusive server binding and bot moderation permissions.'}
          </Text>
          {form.mode === 'membership' && clientId ? (
            <Button
              variant='outline'
              onPress={() => void installBot(selection.id)}
            >
              Update bot permissions
            </Button>
          ) : null}
          <DiscordOptions
            key={selection.id}
            groupId={groupId}
            guildId={selection.id}
            form={form}
          />
        </>
      ) : null}
      {form.connection?.synchronizationError ? (
        <Text accessibilityLiveRegion='polite'>
          {form.connection.synchronizationError}
        </Text>
      ) : null}
      {form.message ? (
        <Text accessibilityLiveRegion='polite'>{form.message}</Text>
      ) : null}
      {form.error ? <Text accessibilityRole='alert'>{form.error}</Text> : null}
    </View>
  );
}

function useSetupOptions(
  groupId: Id<'groups'>,
  guildId: string,
  active = true
) {
  const read = useAction(api.groupDiscord.actions.listSetupOptions);
  const [options, setOptions] = useState<SetupOptions>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active) return;
    let current = true;
    void read({ groupId, guildId }).then(
      result => {
        if (current) setOptions(result);
      },
      () => {
        if (current) setFailed(true);
      }
    );
    return () => {
      current = false;
    };
  }, [active, attempt, groupId, guildId, read]);

  return {
    options,
    failed,
    retry: () => {
      setFailed(false);
      setAttempt(value => value + 1);
    },
  };
}

function SavedLandingChannel({
  groupId,
  guildId,
  channelId,
  linked,
}: {
  groupId: Id<'groups'>;
  guildId: string;
  channelId: string;
  linked: boolean;
}) {
  const { options } = useSetupOptions(groupId, guildId, linked);
  const channel = options?.channels.find(option => option.id === channelId);
  return (
    <Text>
      {channel
        ? `Landing channel: #${channel.name}`
        : 'A landing channel is set.'}
    </Text>
  );
}

function DiscordOptions({
  groupId,
  guildId,
  form,
}: {
  groupId: Id<'groups'>;
  guildId: string;
  form: ConnectionForm;
}) {
  const { options, failed, retry } = useSetupOptions(groupId, guildId);
  if (failed)
    return (
      <View className='gap-2'>
        <Text accessibilityRole='alert'>
          Could not load channels and roles.
        </Text>
        <Button
          variant='outline'
          accessibilityLabel='Retry loading channels and roles'
          onPress={retry}
        >
          Retry loading channels and roles
        </Button>
      </View>
    );
  if (!options)
    return (
      <Text accessibilityLiveRegion='polite'>Loading channels and roles…</Text>
    );

  return (
    <View className='gap-3'>
      <OptionPicker
        label='Landing channel (optional)'
        value={form.landingChannelId}
        fallback={
          form.landingChannelId
            ? 'Previously selected channel'
            : 'Let Discord pick the channel'
        }
        options={[
          { id: '', name: 'Let Discord pick the channel' },
          ...options.channels.map(channel => ({
            ...channel,
            name: `#${channel.name}`,
          })),
        ]}
        onSelect={form.setLandingChannelId}
        disabled={form.busy}
      />
      {form.mode === 'role' && options.roles.length > 0 ? (
        <OptionPicker
          label='Group role option'
          value={form.roleId}
          fallback='Create a Group role'
          options={[{ id: '', name: 'Create a Group role' }, ...options.roles]}
          onSelect={form.setRoleId}
          disabled={form.busy}
        />
      ) : null}
      <Button
        accessibilityLabel='Save Discord connection'
        disabled={form.busy}
        isLoading={form.busy}
        onPress={() => void form.save()}
      >
        Save Discord connection
      </Button>
    </View>
  );
}

function OptionPicker({
  label,
  value,
  fallback,
  options,
  onSelect,
  disabled,
}: {
  label: string;
  value: string;
  fallback: string;
  options: SetupOptions['channels'];
  onSelect: (id: string) => void;
  disabled: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <View className='gap-2'>
      <Text className='text-sm font-semibold'>{label}</Text>
      <Pressable
        className='min-h-[44px] justify-center rounded-input border border-border px-3 py-2'
        accessibilityRole='button'
        accessibilityLabel={label}
        accessibilityValue={{
          text: options.find(option => option.id === value)?.name ?? fallback,
        }}
        accessibilityState={{ expanded, disabled }}
        disabled={disabled}
        onPress={() => setExpanded(open => !open)}
      >
        <Text>
          {options.find(option => option.id === value)?.name ?? fallback}
        </Text>
      </Pressable>
      {expanded
        ? options.map(item => (
            <Choice
              key={item.id}
              label={item.name}
              selected={value === item.id}
              disabled={disabled}
              onPress={() => {
                onSelect(item.id);
                setExpanded(false);
              }}
            />
          ))
        : null}
    </View>
  );
}

function Choice({
  label,
  accessibilityLabel = label,
  selected,
  disabled,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole='radio'
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      className={
        selected
          ? 'min-h-[44px] justify-center rounded-input border-2 border-primary bg-primary/5 px-3 py-2'
          : 'min-h-[44px] justify-center rounded-input border-2 border-border px-3 py-2'
      }
    >
      <Text>{label}</Text>
    </Pressable>
  );
}

export function GroupDiscordRetiredStatus({
  groupId,
}: {
  groupId: Id<'groups'>;
}) {
  const connection = useGroupDiscordConnection({ groupId, retiredOnly: true });
  if (!connection) return null;
  return (
    <View className='gap-2 rounded-card border border-border p-4'>
      <Text accessibilityRole='header'>Discord handback</Text>
      <Text>
        Retained roles and server membership are managed by Discord staff. The
        server and bot remain.
      </Text>
      <Text accessibilityLiveRegion='polite'>
        {connection.cleanupPending
          ? (connection.synchronizationError ??
            'Discord removal is pending. Removal has not been confirmed.')
          : 'No Discord removals remain pending. Handback does not remove retained access.'}
      </Text>
      {connection.handedBackRoleIds?.length ? (
        <Text>Retired roles are managed by Discord staff.</Text>
      ) : null}
    </View>
  );
}
