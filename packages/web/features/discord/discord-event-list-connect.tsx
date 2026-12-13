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

export function DiscordEventListConnect({ state }: { state: string }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const [confirm, setConfirm] = useState(false);
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState(false);
  const result = useQuery(
    api.discordInteractions.link.confirm,
    confirm && isAuthenticated && state ? { state } : 'skip'
  );
  const returnTo = `/discord/connect?state=${encodeURIComponent(state)}`;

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

  if (!state || result?.status === 'expired') {
    return (
      <ConnectPanel>
        <p role='alert'>
          This link has expired. Run <code>/event list</code> in Discord to get
          a new one.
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
        <p>Sign in or create a Groupi account to see your events.</p>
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
          Connect the Discord account you used to run <code>/event list</code>.
        </p>
        {error && (
          <p role='alert'>Discord couldn’t finish connecting. Try again.</p>
        )}
        <Button disabled={linking} onClick={linkDiscord}>
          {linking ? 'Opening Discord…' : 'Connect Discord account'}
        </Button>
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
          <p>You have no upcoming events or events collecting availability.</p>
        )}
      </ConnectPanel>
    );
  }
  return (
    <ConnectPanel>
      <p>Confirm the Discord account that requested your private event list.</p>
      <Button onClick={() => setConfirm(true)}>Confirm and see events</Button>
    </ConnectPanel>
  );
}
