'use client';
import { useEffect, useState } from 'react';
import { useAction } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { api } from '@/convex/_generated/api';
import { DiscordServerPicker } from '@/features/discord';
import { authClient } from '@/lib/auth-client';
import { ContextHelp } from '@/components/molecules/context-help';
import { UserInfoCard } from '@/components/molecules/user-info-card';
import { useHasLinkedProviders } from '@/hooks/convex/use-accounts';
import type { Id } from '@/convex/_generated/dataModel';
import {
  useGroupDiscordSettings,
  useGroupDiscordConnection,
} from '@/hooks/convex/use-group-discord';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog';

export function GroupDiscordSettings({ groupId }: { groupId: Id<'groups'> }) {
  const providers = useHasLinkedProviders();
  const form = useGroupDiscordSettings(
    { groupId },
    { refreshMetadataOnMount: providers?.discord === true }
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const connection = form.connection;
  const clientId = process.env.NEXT_PUBLIC_DISCORD_CLIENT_ID;
  // Match the Group backend's required capabilities; Event scheduling alone
  // does not request Kick/Ban for membership mode. Never request Administrator.
  const botPermissions = form.mode === 'role' ? '268435585' : '135';
  const installUrl = (guildId?: string) =>
    clientId
      ? `https://discord.com/api/oauth2/authorize?client_id=${clientId}&permissions=${botPermissions}&scope=bot${guildId ? `&guild_id=${encodeURIComponent(guildId)}&disable_guild_select=true` : ''}`
      : null;
  const install = installUrl(connection?.guildId);
  const recovery = (
    <div className='flex flex-wrap gap-2'>
      <Button type='button' variant='outline' size='sm' asChild>
        <a href='/settings/account'>Link Discord</a>
      </Button>
      {install ? (
        <Button type='button' variant='outline' size='sm' asChild>
          <a href={install} target='_blank' rel='noopener noreferrer'>
            Install Bot
          </a>
        </Button>
      ) : (
        <p className='text-sm text-muted-foreground'>
          Bot installation is unavailable. Contact a Group owner.
        </p>
      )}
    </div>
  );
  const feedback = (
    <>
      {form.message && (
        <p role='status' className='text-sm'>
          {form.message}
        </p>
      )}
      {form.error && (
        <p role='alert' className='break-words text-sm text-error'>
          {form.error}
        </p>
      )}
    </>
  );
  if (connection === undefined)
    return <p role='status'>Loading Discord connection…</p>;
  if (connection && connection.status !== 'disabled')
    return (
      <section
        aria-label='Group Discord connection'
        className='min-w-0 space-y-4'
      >
        <div className='flex min-w-0 flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between'>
          <div className='min-w-0 flex-1'>
            <UserInfoCard
              className='min-w-0 w-full [&_span]:whitespace-normal [&_span]:break-words'
              avatar={{
                src: connection.guildIconUrl,
                fallback: connection.guildName.slice(0, 2),
              }}
              name={connection.guildName}
              subtitle={
                connection.mode === 'role'
                  ? connection.roleName || 'Group role'
                  : 'Server membership'
              }
            />
          </div>
          <Badge
            variant={
              connection.status === 'active'
                ? 'success'
                : connection.status === 'blocked'
                  ? 'destructive'
                  : 'warning'
            }
          >
            {connection.status === 'active'
              ? 'Connected'
              : connection.status === 'blocked'
                ? 'Needs attention'
                : 'Connecting'}
          </Badge>
        </div>
        {connection.status === 'pending' && (
          <p role='status' className='text-sm text-muted-foreground'>
            Discord setup is in progress. If it does not finish, check the bot
            installation and your linked account.
          </p>
        )}
        {connection.status === 'blocked' && (
          <p role='alert' className='break-words text-sm text-error'>
            Setup needs attention.{' '}
            {connection.mode === 'membership'
              ? 'The bot needs Kick Members and Ban Members permissions and a role above enrolled members.'
              : 'Check that the bot can manage the selected Group role.'}{' '}
            {connection.error}
          </p>
        )}
        {connection.synchronizationError && (
          <p role='status' className='break-words text-sm text-error'>
            {connection.synchronizationError}
          </p>
        )}
        {(connection.status !== 'active' ||
          form.error ||
          connection.synchronizationError) &&
          recovery}
        {connection.handedBackRoleIds?.length ? (
          <p className='text-sm text-muted-foreground'>
            Retired setup roles are managed by Discord staff.
          </p>
        ) : null}
        <AlertDialog
          open={confirmOpen}
          onOpenChange={open => {
            if (!form.busy) {
              setConfirmOpen(open);
              if (!open) form.setHandbackConfirmed(false);
            }
          }}
        >
          <AlertDialogTrigger asChild>
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={form.busy}
            >
              Disable Discord connection
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Disable Discord connection?</AlertDialogTitle>
              <AlertDialogDescription>
                Retained roles and server membership return to Discord staff.
                Pending removals still run. The server and bot remain. Members
                must connect again after a new setup.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <label className='flex items-start gap-2 text-sm'>
              <input
                type='checkbox'
                className='mt-1 shrink-0'
                checked={form.handbackConfirmed}
                disabled={form.busy}
                onChange={event =>
                  form.setHandbackConfirmed(event.target.checked)
                }
              />
              I understand Discord handback
            </label>
            {feedback}
            <AlertDialogFooter className='gap-2'>
              <AlertDialogCancel disabled={form.busy}>Cancel</AlertDialogCancel>
              <Button
                disabled={form.busy || !form.handbackConfirmed}
                onClick={() => void form.disable()}
              >
                {form.busy ? 'Disabling…' : 'Confirm disable'}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        {!confirmOpen && feedback}
      </section>
    );
  if (!providers) return <p role='status'>Checking your Discord account…</p>;
  if (!providers.discord) return <GroupDiscordAccountLink groupId={groupId} />;

  return (
    <GroupDiscordSetup groupId={groupId} form={form} installUrl={installUrl}>
      {feedback}
    </GroupDiscordSetup>
  );
}

function GroupDiscordAccountLink({ groupId }: { groupId: Id<'groups'> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function link() {
    setBusy(true);
    setError('');
    try {
      const result = await authClient.linkSocial({
        provider: 'discord',
        scopes: ['identify', 'guilds'],
        // Better Auth accepts fragments on trusted absolute callbacks.
        callbackURL: new URL(
          `/groups/${encodeURIComponent(groupId)}/settings/addons#group-discord-heading`,
          window.location.origin
        ).href,
      });
      if (result.error)
        throw new Error(result.error.message || 'Discord was not linked.');
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Could not link Discord.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className='flex flex-col items-start gap-3'>
      <p className='text-sm text-muted-foreground'>
        Link your Discord account to choose a server you manage.
      </p>
      <Button type='button' disabled={busy} onClick={() => void link()}>
        {busy ? 'Opening Discord…' : 'Link Discord'}
      </Button>
      {error && (
        <p role='alert' className='text-sm text-error'>
          {error}
        </p>
      )}
    </div>
  );
}

function GroupDiscordSetup({
  groupId,
  form,
  installUrl,
  children,
}: {
  groupId: Id<'groups'>;
  form: ReturnType<typeof useGroupDiscordSettings>;
  installUrl: (guildId?: string) => string | null;
  children: React.ReactNode;
}) {
  const [selectedGuildId, setSelectedGuildId] = useState<string | null>(null);
  const connection = form.connection;
  const updatePermissions =
    form.mode === 'membership' && selectedGuildId
      ? installUrl(selectedGuildId)
      : null;

  return (
    <form
      className='flex min-w-0 flex-col gap-4'
      aria-label='Group Discord connection'
      onSubmit={event => {
        event.preventDefault();
        if (selectedGuildId) void form.save();
      }}
    >
      <div className='flex items-center gap-2'>
        <p className='text-sm text-muted-foreground'>
          Connect a server you manage.
        </p>
        <ContextHelp label='About Discord permissions'>
          Setup does not change channel permissions or grant staff roles.
          Discord roles do not grant Group membership or management permissions.
        </ContextHelp>
      </div>
      <DiscordServerPicker
        linked
        selectedGuildId={selectedGuildId}
        invitePermissions={form.mode === 'role' ? '268435585' : '135'}
        disabled={form.busy}
        onSelect={guild => {
          if (guild.id !== form.guildId) {
            form.setGuildId(guild.id);
            form.setLandingChannelId('');
            form.setRoleId('');
          }
          setSelectedGuildId(guild.id);
        }}
      />
      {selectedGuildId && (
        <>
          <fieldset disabled={form.busy} className='flex flex-col gap-2'>
            <legend className='mb-2 text-sm font-medium'>
              Connection mode
            </legend>
            <label className='flex gap-2 text-sm'>
              <input
                type='radio'
                name={`discord-mode-${groupId}`}
                checked={form.mode === 'role'}
                onChange={() => form.setMode('role')}
              />
              Group role
            </label>
            <label className='flex gap-2 text-sm'>
              <input
                type='radio'
                name={`discord-mode-${groupId}`}
                checked={form.mode === 'membership'}
                onChange={() => form.setMode('membership')}
              />
              Server membership only
            </label>
          </fieldset>
          <p className='text-sm text-muted-foreground'>
            {form.mode === 'role'
              ? 'When access ends, only the Group role is removed. Server membership remains.'
              : 'When access ends, Groupi may remove or ban enrolled server members. This requires an exclusive server binding, Kick Members and Ban Members permissions. Discord staff must manage accounts at or above the bot’s role.'}
          </p>
          {updatePermissions && (
            <Button
              asChild
              type='button'
              variant='outline'
              size='sm'
              className='w-fit'
            >
              <a
                href={updatePermissions}
                target='_blank'
                rel='noopener noreferrer'
              >
                Update bot permissions
              </a>
            </Button>
          )}
          <GroupDiscordSetupOptions
            key={selectedGuildId}
            groupId={groupId}
            guildId={selectedGuildId}
            form={form}
          />
        </>
      )}
      {connection?.handedBackRoleIds?.length ? (
        <p className='text-sm text-muted-foreground'>
          Retired setup roles are managed by Discord staff.
        </p>
      ) : null}
      {connection?.synchronizationError && (
        <p role='status' className='break-words text-sm text-error'>
          {connection.synchronizationError}
        </p>
      )}
      {children}
    </form>
  );
}

type SetupOptions = FunctionReturnType<
  typeof api.groupDiscord.actions.listSetupOptions
>;

function GroupDiscordSetupOptions({
  groupId,
  guildId,
  form,
}: {
  groupId: Id<'groups'>;
  guildId: string;
  form: ReturnType<typeof useGroupDiscordSettings>;
}) {
  const listOptions = useAction(api.groupDiscord.actions.listSetupOptions);
  const [options, setOptions] = useState<SetupOptions>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    listOptions({ groupId, guildId }).then(
      response => {
        if (current) setOptions(response);
      },
      () => {
        if (current) setError('Could not load channels and roles. Try again.');
      }
    );
    return () => {
      current = false;
    };
  }, [attempt, groupId, guildId, listOptions]);

  if (error)
    return (
      <div className='flex flex-col items-start gap-2'>
        <p role='alert' className='text-sm text-error'>
          {error}
        </p>
        <Button
          type='button'
          size='sm'
          variant='outline'
          disabled={form.busy}
          onClick={() => {
            setError('');
            setAttempt(value => value + 1);
          }}
        >
          Retry loading channels and roles
        </Button>
      </div>
    );

  if (!options) return <p role='status'>Loading channels and roles…</p>;

  return (
    <div className='flex flex-col gap-4'>
      <div className='flex flex-col gap-2'>
        <Label htmlFor='group-discord-landing-channel'>
          Landing channel (optional)
        </Label>
        <Select
          value={form.landingChannelId || 'default'}
          onValueChange={id =>
            form.setLandingChannelId(id === 'default' ? '' : id)
          }
          disabled={form.busy}
        >
          <SelectTrigger id='group-discord-landing-channel'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value='default'>
                Let Discord pick the channel
              </SelectItem>
              {form.landingChannelId &&
                !options.channels.some(
                  option => option.id === form.landingChannelId
                ) && (
                  <SelectItem value={form.landingChannelId}>
                    Previously selected channel
                  </SelectItem>
                )}
              {options.channels.map(channel => (
                <SelectItem key={channel.id} value={channel.id}>
                  #{channel.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      {form.mode === 'role' && (options.roles.length > 0 || form.roleId) && (
        <div className='flex flex-col gap-2'>
          <Label htmlFor='group-discord-role'>Group role</Label>
          <Select
            value={form.roleId || 'new'}
            onValueChange={id => form.setRoleId(id === 'new' ? '' : id)}
            disabled={form.busy}
          >
            <SelectTrigger id='group-discord-role'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value='new'>Create a Group role</SelectItem>
                {form.roleId &&
                  !options.roles.some(role => role.id === form.roleId) && (
                    <SelectItem value={form.roleId}>
                      Previously selected role
                    </SelectItem>
                  )}
                {options.roles.map(role => (
                  <SelectItem key={role.id} value={role.id}>
                    {role.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      )}
      <Button type='submit' disabled={form.busy} className='w-fit'>
        {form.busy ? 'Saving…' : 'Save Discord connection'}
      </Button>
    </div>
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
    <section
      aria-label='Retired Discord connection'
      className='space-y-2 rounded-card border border-border p-4'
    >
      <h2>Discord handback</h2>
      <p>
        Retained roles and server membership are managed by Discord staff. The
        server and bot remain.
      </p>
      <p role='status'>
        {connection.cleanupPending
          ? (connection.synchronizationError ??
            'Discord removal is pending. Removal has not been confirmed.')
          : 'No Discord removals remain pending. Handback does not remove retained access.'}
      </p>
      {connection.handedBackRoleIds?.length ? (
        <p>Retired setup roles are managed by Discord staff.</p>
      ) : null}
    </section>
  );
}
