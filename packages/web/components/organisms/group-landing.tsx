'use client';
import { GroupDiscordRetiredStatus } from './group-discord-settings';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/molecules/empty-state';
import { useConvexAuth } from 'convex/react';
import { Id } from '@/convex/_generated/dataModel';
import { useGroupLanding } from '@/hooks/convex/use-groups';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { GroupLandingInvitation } from './group-landing-invitation';
import { Button } from '@/components/ui/button';

function subscribeToHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

export function GroupLanding({ groupId }: { groupId: Id<'groups'> }) {
  const hash = useSyncExternalStore(
    subscribeToHash,
    () => window.location.hash,
    () => ''
  );
  const group = useGroupLanding(groupId);
  const { isAuthenticated, isLoading } = useConvexAuth();
  if (group === undefined)
    return (
      <div
        role='status'
        className='mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6'
      >
        <span className='sr-only'>Loading Group…</span>
        <Skeleton className='h-28 w-full rounded-card' />
        <Skeleton className='h-48 w-full rounded-card' />
      </div>
    );
  if (group === null)
    return (
      <div role='alert' className='mx-auto max-w-xl px-4 py-8'>
        <EmptyState
          message='This Group is unavailable.'
          action={
            <Button variant='outline' asChild>
              <Link href='/groups'>Your groups</Link>
            </Button>
          }
        />
        <GroupDiscordRetiredStatus groupId={groupId} />
      </div>
    );
  const returnPath = `/g/${group.groupId}${hash}`;
  return (
    <main className='mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-10 sm:px-6 sm:py-16'>
      <header className='flex min-w-0 flex-col gap-5 border-b border-border pb-8'>
        <Avatar className='size-20 self-start'>
          <AvatarImage src={group.image ?? undefined} alt='' />
          <AvatarFallback>{group.name.slice(0, 1)}</AvatarFallback>
        </Avatar>
        <h1 className='break-words font-heading text-3xl font-bold tracking-tight sm:text-4xl'>
          {group.name}
        </h1>
        {group.description && (
          <p className='whitespace-pre-wrap break-words leading-relaxed text-muted-foreground'>
            {group.description}
          </p>
        )}
      </header>
      {!isLoading &&
        (isAuthenticated ? (
          <GroupLandingInvitation
            groupId={group.groupId}
            showApplicationHistory={hash === '#group-applications'}
          />
        ) : (
          <Button className='self-start' asChild>
            <Link href={`/sign-in?redirect=${encodeURIComponent(returnPath)}`}>
              Sign in or sign up
            </Link>
          </Button>
        ))}
    </main>
  );
}
