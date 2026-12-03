'use client';

import { useMutation, useQuery } from 'convex/react';
import { createGroupEventOrganizerHooks } from '@groupi/shared/hooks';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { Button } from '@/components/ui/button';

const { useGroupEventOrganizerInvitation } = createGroupEventOrganizerHooks(
  api,
  { useMutation, useQuery }
);

export function GroupEventOrganizerInvitation({
  eventId,
  personId,
}: {
  eventId: Id<'events'>;
  personId: Id<'persons'>;
}) {
  const { pending, busy, error, message, decide } =
    useGroupEventOrganizerInvitation({ eventId }, personId);
  if (!pending && !message) return null;
  return (
    <section
      aria-label='Organizer invitation'
      aria-busy={busy}
      className='space-y-3 border-b border-border pb-4'
    >
      {pending && (
        <>
          <h2 className='font-heading font-semibold'>Organizer invitation</h2>
          <p className='text-sm text-muted-foreground'>
            Choose whether to help manage this Event.
          </p>
          <div className='flex flex-wrap gap-2'>
            <Button disabled={busy} onClick={() => void decide('ACCEPTED')}>
              Accept Organizer role
            </Button>
            <Button
              variant='outline'
              disabled={busy}
              onClick={() => void decide('DECLINED')}
            >
              Decline
            </Button>
          </div>
        </>
      )}
      {error && (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      )}
      {message && (
        <p role='status' className='text-sm'>
          {message}
        </p>
      )}
    </section>
  );
}
