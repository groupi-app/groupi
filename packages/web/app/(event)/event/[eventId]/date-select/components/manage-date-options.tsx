'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import type { Id } from '@/convex/_generated/dataModel';
import { DateSelectSkeleton } from '@/components/skeletons';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useEventPotentialDates } from '@/hooks/convex/use-availability';
import { useChooseDateTime } from '@/hooks/mutations/use-choose-date-time';

export function ManageDateOptions({
  eventId,
  timezone,
}: {
  eventId: Id<'events'>;
  timezone?: string;
}) {
  const dates = useEventPotentialDates(eventId);
  const chooseDateTime = useChooseDateTime();
  const router = useRouter();
  const [saving, setSaving] = useState(false);

  if (dates === undefined) return <DateSelectSkeleton />;
  if (dates.length === 0) return <p>No proposed dates.</p>;

  const formatter = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: timezone,
  });

  return (
    <ul className='mt-4 space-y-3'>
      {dates.map(date => {
        const start = formatter.format(date.dateTime);
        const label =
          date.endDateTime == null
            ? start
            : `${start} – ${formatter.format(date.endDateTime)}`;
        return (
          <li key={date.id} className='space-y-1'>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant='outline'>{label}</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Choose event date?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {label} will become the confirmed event date.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={saving}>
                    Cancel
                  </AlertDialogCancel>
                  <Button
                    disabled={saving}
                    onClick={async () => {
                      setSaving(true);
                      try {
                        await chooseDateTime({
                          source: 'poll',
                          eventId,
                          dateTime: new Date(date.dateTime),
                          endDateTime:
                            date.endDateTime == null
                              ? null
                              : new Date(date.endDateTime),
                          potentialDateTimeId: date.id,
                        });
                        toast.success('Event date selected');
                        router.push(`/event/${eventId}`);
                      } catch {
                        toast.error('Unable to select the date. Try again.');
                      } finally {
                        setSaving(false);
                      }
                    }}
                  >
                    {saving ? 'Choosing…' : 'Choose Date'}
                  </Button>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            {date.note && <p className='text-muted-foreground'>{date.note}</p>}
          </li>
        );
      })}
    </ul>
  );
}
