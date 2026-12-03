'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ChevronRight,
  ClipboardList,
  Layers,
  Pencil,
  Puzzle,
  Shield,
  UserPlus,
  Users,
} from 'lucide-react';
import type { Id } from '@/convex/_generated/dataModel';
import { SettingsPageTemplate } from '@/components/templates/settings-page-template';
import { useGroup } from '@/hooks/convex/use-groups';
import { cn } from '@/lib/utils';

type Group = NonNullable<ReturnType<typeof useGroup>>;

export function canOpenGroupSettings(group: Group) {
  return (
    group.canManageIdentity ||
    group.canManageMembers ||
    group.canManageInvitations
  );
}

function settingsLinks(groupId: Id<'groups'>, group: Group) {
  const href = `/groups/${groupId}/settings`;
  return [
    {
      title: 'Edit Group',
      href: `/groups/${groupId}/edit`,
      icon: Pencil,
      show: group.canManageIdentity,
    },
    {
      title: 'Your membership',
      href: `${href}/membership`,
      icon: Users,
      show: true,
    },
    {
      title: 'Admissions',
      href: `${href}/admissions`,
      icon: Users,
      show: group.canManageMembers || group.canManageRoles,
    },
    {
      title: 'Invitations',
      href: `${href}/invitations`,
      icon: UserPlus,
      show: group.canManageInvitations,
    },
    {
      title: 'Questionnaire',
      href: `${href}/questionnaire`,
      icon: ClipboardList,
      show: group.canManageMembers || group.canManageRoles,
    },
    {
      title: 'Content',
      href: `${href}/content`,
      icon: Layers,
      show: group.canManageMembers,
    },
    {
      title: 'Add-ons',
      href: `${href}/addons`,
      icon: Puzzle,
      show: group.canManageMembers,
    },
    {
      title: 'Ownership & safety',
      href: `${href}/ownership`,
      icon: Shield,
      show: group.canManageMembers || group.canManageIdentity,
    },
  ].filter(item => item.show);
}

export function GroupSettingsSidebar({
  groupId,
  group,
  pathname,
}: {
  groupId: Id<'groups'>;
  group: Group;
  pathname: string;
}) {
  return (
    <aside className='hidden min-w-0 self-start border-e border-border py-8 pe-3 md:sticky md:top-20 md:block'>
      <Link
        href={`/groups/${groupId}`}
        className='mb-4 flex items-center gap-2 rounded-button px-3 py-2 text-sm text-muted-foreground hover:text-foreground'
      >
        <ArrowLeft className='size-4 shrink-0' aria-hidden />
        <span className='truncate'>{group.name}</span>
      </Link>
      <nav aria-label='Group settings' className='flex flex-col gap-1'>
        {settingsLinks(groupId, group).map(item => {
          const selected =
            pathname === item.href || pathname.startsWith(item.href + '/');
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={selected ? 'page' : undefined}
              className={cn(
                'rounded-button px-3 py-2 text-sm font-medium transition-colors hover:bg-accent',
                selected && 'bg-accent text-accent-foreground'
              )}
            >
              {item.title}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}

export function GroupSettingsHome() {
  const { groupId } = useParams<{ groupId: Id<'groups'> }>();
  const group = useGroup(groupId);
  const router = useRouter();
  const defaultCategory =
    group?.canManageMembers || group?.canManageRoles
      ? 'admissions'
      : group?.canManageInvitations
        ? 'invitations'
        : 'ownership';
  const canManage = Boolean(group && canOpenGroupSettings(group));

  useEffect(() => {
    if (!canManage) return;
    const openDesktopCategory = () => {
      if (window.innerWidth >= 768) {
        router.replace(`/groups/${groupId}/settings/${defaultCategory}`);
      }
    };
    openDesktopCategory();
    window.addEventListener('resize', openDesktopCategory, { passive: true });
    return () => window.removeEventListener('resize', openDesktopCategory);
  }, [canManage, defaultCategory, groupId, router]);

  if (!group || !canManage) return null;

  return (
    <SettingsPageTemplate
      title='Group settings'
      backHref={`/groups/${groupId}`}
      backLabel={group.name}
      className='md:hidden'
    >
      <nav
        aria-label='Group settings categories'
        className='flex flex-col gap-2'
      >
        {settingsLinks(groupId, group).map(({ href, title, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className='flex items-center gap-3 rounded-card border border-border bg-card p-4 font-medium transition-colors hover:bg-accent'
          >
            <Icon
              className='size-5 shrink-0 text-muted-foreground'
              aria-hidden
            />
            <span className='flex-1'>{title}</span>
            <ChevronRight
              className='size-5 shrink-0 text-muted-foreground'
              aria-hidden
            />
          </Link>
        ))}
      </nav>
    </SettingsPageTemplate>
  );
}
