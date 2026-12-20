'use client';

import { useEffect, useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Copy,
  ExternalLink,
  MoreHorizontal,
  Settings,
  UserRound,
} from 'lucide-react';
import type { Id } from '@/convex/_generated/dataModel';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/molecules/empty-state';
import { useGroupApplications } from '@/hooks/convex/use-group-applications';
import { useGroup } from '@/hooks/convex/use-groups';
import { GroupContentFeed } from '@/features/group-posts';
import { GroupDiscordRetiredStatus } from './group-discord-settings';
import { GroupMembersPreview } from './group-members-preview';
import { GroupSharedEvents } from './group-shared-events';

export function GroupDetail({ groupId }: { groupId: Id<'groups'> }) {
  const group = useGroup(groupId);
  const creation = useQuery(
    api.groupEvents.queries.getCreationContext,
    group ? { groupId } : 'skip'
  );
  const router = useRouter();
  const [shareMessage, setShareMessage] = useState('');
  const base = `/groups/${groupId}`;
  const canManage =
    group?.canManageMembers ||
    group?.canManageIdentity ||
    group?.canManageInvitations;
  const canReview = group?.canManageMembers || group?.canManageRoles;
  const pending = useGroupApplications(
    canReview
      ? {
          groupId,
          status: 'PENDING',
          paginationOpts: { cursor: null, numItems: 1 },
        }
      : 'skip'
  );

  useEffect(() => {
    const destinations: Record<string, string> = {
      '#delete-group': 'ownership',
      '#group-applications': 'admissions',
      '#group-discord-heading': 'addons',
    };
    const redirect = () => {
      const hash = window.location.hash;
      const destination = destinations[hash];
      const allowed =
        destination === 'ownership'
          ? group?.canManageIdentity
          : group?.canManageMembers;
      if (destination && allowed)
        router.replace(`${base}/settings/${destination}${hash}`);
    };
    redirect();
    window.addEventListener('hashchange', redirect);
    return () => window.removeEventListener('hashchange', redirect);
  }, [base, group, router]);

  if (group === undefined)
    return (
      <div
        role='status'
        className='mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6'
      >
        <span className='sr-only'>Loading Group…</span>
        <Skeleton className='h-24 w-full rounded-card' />
        <Skeleton className='h-10 w-48 rounded-card' />
        <Skeleton className='h-48 w-full rounded-card' />
      </div>
    );
  if (group === null)
    return (
      <div role='alert' className='mx-auto max-w-xl px-4 py-8'>
        <EmptyState
          message='Group unavailable'
          description='You may not have access, or it may have been deleted.'
          action={
            <Button variant='outline' asChild>
              <Link href='/groups'>Your Groups</Link>
            </Button>
          }
        />
        <GroupDiscordRetiredStatus groupId={groupId} />
      </div>
    );

  const requiresOnboarding =
    group.joiningQuestionnaire?.canAccessMemberContent === false;
  const landingHref = `/g/${groupId}`;

  async function copyGroupLink() {
    const url = new URL(landingHref, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setShareMessage('Group link copied');
    } catch {
      setShareMessage(`Copy this link to share the group: ${url}`);
    }
  }

  return (
    <main className='mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8'>
      <Link
        className='flex w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground'
        href='/groups'
      >
        <ArrowLeft className='size-4' aria-hidden />
        Your Groups
      </Link>
      <header className='space-y-3'>
        <div className='flex min-w-0 items-start gap-3 sm:gap-4'>
          <Avatar className='size-14 shrink-0 sm:size-16'>
            <AvatarImage src={group.image} alt='' />
            <AvatarFallback>{group.name.slice(0, 1)}</AvatarFallback>
          </Avatar>
          <div className='min-w-0 flex-1 space-y-2'>
            <h1 className='break-words font-heading text-3xl font-semibold sm:text-4xl'>
              {group.name}
            </h1>
            {group.viewerRole !== 'MEMBER' && (
              <Badge variant='secondary'>
                {group.viewerRole === 'OWNER' ? 'Owner' : 'Moderator'}
              </Badge>
            )}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant='ghost' size='icon' aria-label='Group actions'>
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end'>
              {canManage && (
                <DropdownMenuItem asChild>
                  <Link href={`${base}/settings`}>
                    <Settings aria-hidden />
                    Group settings
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild>
                <Link href={`${base}/settings/membership`}>
                  <UserRound aria-hidden />
                  Your membership
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void copyGroupLink()}>
                <Copy aria-hidden />
                Copy group link
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={landingHref}>
                  <ExternalLink aria-hidden />
                  Open group link
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {group.description && (
          <p className='max-w-2xl whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground'>
            {group.description}
          </p>
        )}
        <p
          role='status'
          className={
            shareMessage
              ? 'break-words text-sm text-muted-foreground'
              : 'sr-only'
          }
        >
          {shareMessage}
        </p>
      </header>
      {requiresOnboarding ? (
        <section className='space-y-2 rounded-card border border-border bg-card p-4'>
          <h2 className='font-heading text-xl font-semibold'>
            Finish onboarding
          </h2>
          <p className='text-sm text-muted-foreground'>
            Complete the joining questionnaire to see shared events and group
            activity.
          </p>
          <Button asChild>
            <Link href={`${base}/questionnaire`}>Finish onboarding</Link>
          </Button>
        </section>
      ) : (
        <GroupMembersPreview
          groupId={groupId}
          memberCount={group.memberCount}
        />
      )}
      {!!pending?.page.length && (
        <Button variant='outline' className='self-start' asChild>
          <Link href={`${base}/settings/admissions#group-applications`}>
            Review applications
          </Link>
        </Button>
      )}
      {!requiresOnboarding && (
        <>
          <GroupSharedEvents
            groupId={groupId}
            groupName={group.name}
            canCreate={group.canShareEvents || creation?.canCreate}
          />
          <GroupContentFeed
            groupId={groupId}
            manager={!!group.canManageMembers}
          />
        </>
      )}
    </main>
  );
}
