'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { Id } from '@/convex/_generated/dataModel';
import { useGroup } from '@/hooks/convex/use-groups';
import { GroupDiscordManagement } from './group-discord-settings';
import { GroupSettingsPanel } from './group-settings-panel';

const policies = [
  { path: 'forms', name: 'Forms' },
  { path: 'lists', name: 'Lists' },
  { path: 'polls', name: 'Polls' },
] as const;

export function GroupAddonsSettings({ groupId }: { groupId: Id<'groups'> }) {
  const group = useGroup(groupId);
  if (!group?.canManageMembers) return null;

  return (
    <GroupSettingsPanel title='Add-ons'>
      <GroupDiscordManagement groupId={groupId} />
      <section
        aria-labelledby='group-content-settings-heading'
        className='flex flex-col gap-3'
      >
        <h2
          id='group-content-settings-heading'
          className='font-heading text-xl font-semibold'
        >
          Content settings
        </h2>
        <ul className='flex flex-col gap-2'>
          {policies.map(({ name, path }) => (
            <li key={path}>
              <Link
                href={`/groups/${groupId}/${path}`}
                className='flex items-center justify-between gap-3 rounded-card border border-border bg-card px-4 py-3 font-medium transition-colors hover:bg-accent'
              >
                {name}
                <ChevronRight
                  className='size-4 text-muted-foreground'
                  aria-hidden
                />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </GroupSettingsPanel>
  );
}
