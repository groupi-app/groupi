'use client';

import Link from 'next/link';
import { useMutation, useQuery } from 'convex/react';
import { createGroupEventOrganizerHooks } from '@groupi/shared/hooks';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';

const { useGroupEventOrganizerContext } = createGroupEventOrganizerHooks(api, {
  useMutation,
  useQuery,
});

export function GroupEventAssociation({ eventId }: { eventId: Id<'events'> }) {
  const context = useGroupEventOrganizerContext({ eventId });
  if (!context) return null;
  const label = <>Group Event · {context.groupName}</>;
  return (
    <p className='text-sm text-muted-foreground'>
      {context.canOpenGroup ? (
        <Link
          className='underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-ring'
          href={`/groups/${context.groupId}`}
        >
          {label}
        </Link>
      ) : (
        label
      )}
    </p>
  );
}
