'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAction } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { Button } from '@/components/ui/button';
import { Icons } from '@/components/icons';
import { cn } from '@/lib/utils';

export interface DiscordGuild {
  id: string;
  name: string;
  icon: string | null;
}

function GuildIcon({ guild }: { guild: DiscordGuild }) {
  const iconUrl = guild.icon
    ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=32`
    : null;

  if (iconUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={iconUrl} alt='' className='size-8 rounded-avatar shrink-0' />
    );
  }

  return (
    <div className='size-8 rounded-avatar bg-bg-interactive flex items-center justify-center shrink-0'>
      <Icons.discord className='size-4 text-muted-foreground' aria-hidden />
    </div>
  );
}

export function DiscordServerPicker({
  linked,
  selectedGuildId,
  onSelect,
  invitePermissions = '17600775979008',
  disabled = false,
}: {
  linked: boolean | undefined;
  selectedGuildId: string | null;
  onSelect: (guild: DiscordGuild) => void;
  invitePermissions?: string;
  disabled?: boolean;
}) {
  const fetchGuilds = useAction(api.discord.actions.getAvailableGuilds);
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
    if (linked) void loadGuilds();
  }, [linked, loadGuilds]);

  if (linked === undefined) {
    return (
      <p className='text-sm text-muted-foreground'>
        Checking your Discord account…
      </p>
    );
  }

  if (!linked) {
    return (
      <div className='space-y-2'>
        <p className='text-sm text-muted-foreground'>
          Link your Discord account to select a server.
        </p>
        <Button variant='outline' size='sm' asChild>
          <a href='/settings/account'>
            <Icons.discord data-icon='inline-start' aria-hidden />
            Link Discord
          </a>
        </Button>
      </div>
    );
  }

  if (isLoading || (!available && !error)) {
    return (
      <p
        role='status'
        className='flex items-center gap-2 text-sm text-muted-foreground'
      >
        <Icons.spinner className='size-4 animate-spin' aria-hidden />
        Loading Discord servers…
      </p>
    );
  }

  if (error) {
    return (
      <div className='space-y-2'>
        <p role='alert' className='text-sm text-error'>
          {error}
        </p>
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={disabled}
          onClick={loadGuilds}
        >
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
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={disabled}
          onClick={loadGuilds}
        >
          Refresh servers
        </Button>
      </div>
    );
  }

  return (
    <div className='space-y-4'>
      {available.length > 0 && (
        <div className='space-y-2'>
          <p className='text-sm font-medium'>Select a Discord server</p>
          <div
            role='group'
            aria-label='Discord servers'
            className='flex flex-col gap-1.5 max-h-60 overflow-y-auto'
          >
            {available.map(guild => {
              const isSelected = guild.id === selectedGuildId;

              return (
                <button
                  key={guild.id}
                  type='button'
                  disabled={disabled}
                  aria-pressed={isSelected}
                  onClick={() => onSelect(guild)}
                  className={cn(
                    'flex items-center gap-3 p-3 rounded-card text-left transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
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
                    <Icons.check
                      className='size-4 text-primary ml-auto shrink-0'
                      aria-hidden
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {invitable.length > 0 && (
        <div className='space-y-2'>
          <p className='text-sm font-medium text-muted-foreground'>
            {available.length > 0
              ? 'Add bot to more servers'
              : 'Add bot to a server'}
          </p>
          <div className='flex flex-col gap-1.5 max-h-60 overflow-y-auto'>
            {invitable.map(guild => {
              const inviteUrl = clientId
                ? `https://discord.com/api/oauth2/authorize?client_id=${clientId}&permissions=${invitePermissions}&scope=bot&guild_id=${guild.id}&disable_guild_select=true`
                : null;

              return (
                <a
                  key={guild.id}
                  href={inviteUrl ?? '#'}
                  target='_blank'
                  rel='noopener noreferrer'
                  aria-label={`Add bot to ${guild.name}`}
                  aria-disabled={disabled || !inviteUrl}
                  onClick={
                    inviteUrl && !disabled ? undefined : e => e.preventDefault()
                  }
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
              Bot installation is unavailable. Contact a Groupi administrator.
            </p>
          )}
          {clientId && (
            <p className='text-xs text-muted-foreground'>
              After adding the bot, click{' '}
              <button
                type='button'
                disabled={disabled}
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
    </div>
  );
}
