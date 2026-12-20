'use client';

import { DateCardList } from '../../components/date-card-list';
import { Icons } from '@/components/icons';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import type { Id } from '@/convex/_generated/dataModel';
import { ManageDateOptions } from './manage-date-options';

export function DateSelectContent({
  eventId,
  isParticipant,
  timezone,
}: {
  eventId: Id<'events'>;
  isParticipant: boolean;
  timezone: string | undefined;
}) {
  return (
    <div className='container max-w-5xl py-4 flex flex-col'>
      <div className='w-max my-2'>
        <Link data-test='full-post-back' href={`/event/${eventId}`}>
          <Button variant={'ghost'} className='flex items-center gap-1 pl-2'>
            <Icons.back />
            <span>Back to Event</span>
          </Button>
        </Link>
      </div>
      <div>
        <h1 className='font-heading text-4xl my-4'>
          Choose a date/time for your event.
        </h1>
        {isParticipant ? (
          <DateCardList />
        ) : (
          <ManageDateOptions eventId={eventId} timezone={timezone} />
        )}
      </div>
    </div>
  );
}
