'use client';

import { type ReactNode, useState } from 'react';
import Link from 'next/link';
import { useConvexAuth, useQuery } from 'convex/react';
import { Button } from '@/components/ui/button';
import { api } from '@/convex/_generated/api';
import { authClient } from '@/lib/auth-client';

function ConnectPanel({
  children,
  title = 'Connect Discord',
}: {
  children: ReactNode;
  title?: string;
}) {
  return (
    <main className='mx-auto w-full max-w-xl px-4 py-8'>
      <section className='space-y-4 rounded-card border border-border bg-card p-5 sm:p-8'>
        <h1 className='font-heading text-2xl font-bold'>{title}</h1>
        {children}
      </section>
    </main>
  );
}

export function DiscordEventListConnect({
  state,
  oauthError = false,
  command = 'list',
}: {
  state: string;
  oauthError?: boolean;
  command?: 'list' | 'rsvp' | 'invite' | 'availability';
}) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const [confirm, setConfirm] = useState(oauthError);
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState(oauthError);
  const [cursor, setCursor] = useState<{
    direction: 'next' | 'previous';
    eventId: string;
  }>();
  const returnParams = new URLSearchParams({ state });
  if (command !== 'list') returnParams.set('command', command);
  const result = useQuery(
    api.discordInteractions.link.confirm,
    confirm && isAuthenticated && state
      ? { state, ...(cursor ? { cursor } : {}) }
      : 'skip'
  );
  const returnTo = `/discord/connect?${returnParams}`;

  async function linkDiscord() {
    setLinking(true);
    setError(false);
    try {
      const linked = await authClient.linkSocial({
        provider: 'discord',
        callbackURL: returnTo,
        errorCallbackURL: returnTo,
      });
      if (linked.error) throw linked.error;
    } catch {
      setError(true);
      setLinking(false);
    }
  }

  const connectionError = error && (
    <p role='alert'>
      Discord couldn’t connect. Try again with the Discord account that ran the
      command.
    </p>
  );
  if (!state || result?.status === 'expired') {
    return (
      <ConnectPanel>
        <p role='alert'>
          This link has expired. Run <code>/event {command}</code> in Discord to
          get a new one.
        </p>
      </ConnectPanel>
    );
  }
  if (isLoading || (isAuthenticated && confirm && !result)) {
    return (
      <ConnectPanel>
        <p role='status'>Checking your Groupi account…</p>
      </ConnectPanel>
    );
  }
  if (!isAuthenticated) {
    return (
      <ConnectPanel>
        <p>Sign in or create a Groupi account to connect Discord.</p>
        {connectionError}
        <Button asChild>
          <Link href={`/sign-in?redirect=${encodeURIComponent(returnTo)}`}>
            Continue to Groupi
          </Link>
        </Button>
      </ConnectPanel>
    );
  }
  if (result?.status === 'link_required') {
    return (
      <ConnectPanel>
        <p>
          Connect the Discord account you used to run{' '}
          <code>/event {command}</code>.
        </p>
        {connectionError}
        <Button disabled={linking} onClick={linkDiscord}>
          {linking ? 'Opening Discord…' : 'Connect Discord account'}
        </Button>
      </ConnectPanel>
    );
  }
  if (result?.status === 'confirmed' && command !== 'list') {
    return (
      <ConnectPanel title='Discord connected'>
        <p>
          Return to Discord and run <code>/event {command}</code> again.
        </p>
      </ConnectPanel>
    );
  }
  if (result?.status === 'confirmed') {
    return (
      <ConnectPanel title='Your Groupi events'>
        <p className='text-sm text-muted-foreground'>
          To see these in Discord, select <strong>Show my events</strong> in
          your private reply.
        </p>
        {result.events.length ? (
          <ul className='divide-y divide-border'>
            {result.events.map(event => (
              <li key={event.id} className='py-3'>
                <Link
                  href={`/event/${event.id}`}
                  className='font-medium underline'
                >
                  {event.title}
                </Link>
                <p className='text-sm text-muted-foreground'>
                  {event.startsAt === null
                    ? 'Collecting availability'
                    : new Date(event.startsAt).toLocaleString(undefined, {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p>
            {result.next || result.previous
              ? 'No upcoming events on this page.'
              : 'You have no upcoming events or events collecting availability.'}
          </p>
        )}
        {(result.previous || result.next) && (
          <div className='flex flex-wrap gap-2'>
            {result.previous && (
              <Button
                variant='outline'
                onClick={() =>
                  setCursor({
                    direction: 'previous',
                    eventId: result.previous ?? '',
                  })
                }
              >
                Previous events
              </Button>
            )}
            {result.next && (
              <Button
                variant='outline'
                onClick={() =>
                  setCursor({ direction: 'next', eventId: result.next ?? '' })
                }
              >
                Next events
              </Button>
            )}
          </div>
        )}
      </ConnectPanel>
    );
  }
  return (
    <ConnectPanel>
      <p>Confirm the Discord account that ran the command.</p>
      <Button onClick={() => setConfirm(true)}>
        {command === 'list'
          ? 'Confirm and see events'
          : 'Confirm Discord account'}
      </Button>
    </ConnectPanel>
  );
}
