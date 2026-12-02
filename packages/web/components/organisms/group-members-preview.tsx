'use client';

import Link from 'next/link';
import type { Id } from '@/convex/_generated/dataModel';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Skeleton } from '@/components/ui/skeleton';
import { useGroupMembers } from '@/hooks/convex/use-group-invitations';

export function GroupMembersPreview({
  groupId,
  memberCount,
}: {
  groupId: Id<'groups'>;
  memberCount: number;
}) {
  const members = useGroupMembers(groupId, { numItems: 6, cursor: null });

  return (
    <section
      aria-labelledby='group-members-preview-heading'
      className='flex flex-wrap items-center gap-x-4 gap-y-2'
    >
      <div className='flex items-center gap-2'>
        <h2
          id='group-members-preview-heading'
          className='font-heading text-lg font-semibold'
        >
          Members
        </h2>
        <span className='rounded-badge bg-muted px-2 py-0.5 text-xs text-muted-foreground'>
          {memberCount}
        </span>
      </div>
      {members === undefined ? (
        <Skeleton className='h-8 w-20 rounded-badge' />
      ) : (
        <ul className='flex -space-x-2' aria-label='Member preview'>
          {members.page.map(member => {
            const name = member.name || member.username || 'Unavailable member';
            return (
              <li key={member.personId}>
                <Avatar
                  className='size-8 border-2 border-background'
                  title={name}
                >
                  <AvatarImage src={member.image ?? undefined} alt='' />
                  <AvatarFallback aria-hidden>
                    {name.slice(0, 1)}
                  </AvatarFallback>
                </Avatar>
                <span className='sr-only'>{name}</span>
              </li>
            );
          })}
        </ul>
      )}
      <Link
        href={`/groups/${groupId}/members`}
        className='text-sm text-primary underline'
      >
        View all members
      </Link>
    </section>
  );
}
