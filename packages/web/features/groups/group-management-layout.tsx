'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useRouteAuth } from '@/hooks/convex/use-route-auth';
import { ArrowLeft } from 'lucide-react';
import type { Id } from '@/convex/_generated/dataModel';
import { useGroup } from '@/hooks/convex/use-groups';
import { Button } from '@/components/ui/button';
import { SettingsPageTemplate } from '@/components/templates/settings-page-template';
import { GroupAnnouncementsSettings } from './group-announcements-settings';
import {
  canOpenGroupSettings,
  GroupSettingsSidebar,
} from './group-settings-navigation';

export function GroupManagementLayout({
  children,
  editing = false,
}: {
  children: ReactNode;
  editing?: boolean;
}) {
  const { groupId } = useParams<{ groupId: Id<'groups'> }>();
  const { isAuthenticated, isLoading } = useRouteAuth();
  const pathname = usePathname();
  // The Group home owns access checks for retired sending links.
  if (pathname === `/groups/${groupId}/settings/announcements`)
    return <GroupAnnouncementsSettings groupId={groupId} />;
  if (isLoading) return <p role='status'>Loading Group…</p>;
  if (!isAuthenticated)
    return (
      <main className='p-6'>
        <Button asChild>
          <Link href={`/sign-in?redirect=${encodeURIComponent(pathname)}`}>
            Sign in or sign up to open Group
          </Link>
        </Button>
      </main>
    );
  return (
    <AuthenticatedGroupManagementLayout
      groupId={groupId}
      pathname={pathname}
      editing={editing}
    >
      {children}
    </AuthenticatedGroupManagementLayout>
  );
}

function AuthenticatedGroupManagementLayout({
  groupId,
  pathname,
  editing,
  children,
}: {
  groupId: Id<'groups'>;
  pathname: string;
  editing: boolean;
  children: ReactNode;
}) {
  const group = useGroup(groupId);
  const groupHref = `/groups/${groupId}`;
  const settingsHref = `${groupHref}/settings`;
  if (group === undefined) return <p role='status'>Loading Group…</p>;

  const canManage = group && canOpenGroupSettings(group);
  const memberSettings = pathname === `${settingsHref}/membership`;
  if (
    !group ||
    !(editing ? group.canManageIdentity : memberSettings || canManage)
  )
    return (
      <main className='mx-auto flex max-w-4xl flex-col items-start gap-4 p-6'>
        <h1 className='font-heading text-2xl font-bold'>
          Group settings unavailable
        </h1>
        <p className='text-muted-foreground'>
          You do not have permission to manage this Group.
        </p>
        <Button asChild variant='outline'>
          <Link href={groupHref}>Return to Group</Link>
        </Button>
      </main>
    );

  return (
    <main className='container mx-auto min-h-screen px-4 md:grid md:grid-cols-[175px_minmax(0,1fr)] md:gap-8'>
      <GroupSettingsSidebar
        groupId={groupId}
        group={group}
        pathname={pathname}
      />
      <div className='min-w-0'>
        {editing ? (
          <SettingsPageTemplate
            title='Edit Group'
            backHref={settingsHref}
            backLabel='Group settings'
            maxWidth='md'
          >
            {children}
          </SettingsPageTemplate>
        ) : (
          <>
            {pathname !== settingsHref && (
              <Link
                href={canManage ? settingsHref : groupHref}
                className='mt-8 flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground md:hidden'
              >
                <ArrowLeft className='size-4' aria-hidden />
                {canManage ? 'Group settings' : group.name}
              </Link>
            )}
            {children}
          </>
        )}
      </div>
    </main>
  );
}
