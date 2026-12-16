'use client';

import { Suspense } from 'react';
import { useRouteAuth } from '@/hooks/convex/use-route-auth';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { GroupsPanel } from '@/components/organisms/groups-panel';
import { GroupInvitationInbox } from '@/components/organisms/group-invitation-inbox';
import { useMyGroupInvites } from '@/hooks/convex/use-group-invitations';

const headingClassName = 'font-heading text-3xl font-medium sm:text-4xl';

export function GroupDirectory() {
  return (
    <main className='mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6'>
      <h1 className={headingClassName}>Your Groups</h1>
      <Suspense fallback={<p role='status'>Loading Groups…</p>}>
        <DirectoryContent />
      </Suspense>
    </main>
  );
}

function DirectoryContent() {
  const { isAuthenticated, isLoading } = useRouteAuth();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const invited = searchParams.get('tab') === 'invited';

  if (isLoading) return <p role='status'>Loading Groups…</p>;
  if (!isAuthenticated) {
    const destination = invited ? `${pathname}?tab=invited` : pathname;
    return (
      <Button asChild className='self-start'>
        <Link href={`/sign-in?redirect=${encodeURIComponent(destination)}`}>
          Sign in or sign up to view Groups
        </Link>
      </Button>
    );
  }

  return <AuthenticatedDirectory invited={invited} />;
}

function AuthenticatedDirectory({ invited }: { invited: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const pending = useMyGroupInvites({ numItems: 100, cursor: null }, 'PENDING');
  const actionableCount =
    pending?.page.filter(invite => invite.available).length ?? 0;
  const invitationCount =
    actionableCount > 0 && pending
      ? `${actionableCount}${pending.isDone ? '' : '+'}`
      : null;

  const selectTab = (value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value === 'invited') params.set('tab', 'invited');
    else params.delete('tab');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
  };
  const openGroup = (groupId: string) => router.push(`/groups/${groupId}`);

  return (
    <Tabs
      value={invited ? 'invited' : 'groups'}
      onValueChange={selectTab}
      className='w-full'
    >
      <TabsList aria-label='Groups' className='w-full sm:max-w-md'>
        <TabsTrigger value='groups' className='flex-1'>
          Your groups
        </TabsTrigger>
        <TabsTrigger value='invited' className='flex-1 gap-1.5'>
          Invited
          {invitationCount && (
            <span
              aria-label={`${invitationCount} pending invitations`}
              className='text-xs text-muted-foreground'
            >
              {invitationCount}
            </span>
          )}
        </TabsTrigger>
      </TabsList>
      <TabsContent value='groups' className='mt-4'>
        {!invited && <GroupsPanel directory onOpenGroup={openGroup} />}
      </TabsContent>
      <TabsContent value='invited' className='mt-4'>
        {invited && <GroupInvitationInbox directory onOpenGroup={openGroup} />}
      </TabsContent>
    </Tabs>
  );
}
