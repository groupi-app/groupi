'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, MapPin, MoreHorizontal, Plus } from 'lucide-react';
import {
  combineGroupUpcomingEvents,
  type GroupUpcomingEventsCursor,
} from '@groupi/shared/hooks';
import type { Id } from '@/convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardActions } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  useGroupOwnedEvents,
  useGroupSharedEvents,
  useWithdrawGroupEventAudience,
} from '@/hooks/convex/use-group-event-audiences';
import { AudienceBoundary } from './audience-boundary';

type GroupSharedEventsProps = {
  groupId: Id<'groups'>;
  groupName?: string;
  canCreate?: boolean;
};

export function GroupSharedEvents(props: GroupSharedEventsProps) {
  return (
    <AudienceBoundary key={props.groupId}>
      <SharedEvents {...props} />
    </AudienceBoundary>
  );
}

function SharedEvents({
  groupId,
  groupName = 'this group',
  canCreate,
}: GroupSharedEventsProps) {
  const [cursor, setCursor] = useState<GroupUpcomingEventsCursor | null>(null);
  const [target, setTarget] = useState<{ id: Id<'events'>; title: string }>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const activeMenu = useRef<HTMLButtonElement | null>(null);
  const owned = useGroupOwnedEvents(
    cursor?.owned === false
      ? 'skip'
      : {
          groupId,
          paginationOpts: { cursor: cursor?.owned ?? null, numItems: 20 },
        }
  );
  const shared = useGroupSharedEvents(
    cursor?.shared === false
      ? 'skip'
      : {
          groupId,
          paginationOpts: { cursor: cursor?.shared ?? null, numItems: 20 },
        }
  );
  const events = combineGroupUpcomingEvents(owned, shared, cursor);
  const withdraw = useWithdrawGroupEventAudience();

  async function stopSharing() {
    if (!target || busy) return;
    setBusy(true);
    setError('');
    try {
      await withdraw({ eventId: target.id, groupId });
      setMessage(`Stopped sharing ${target.title} with ${groupName}.`);
      activeMenu.current = null;
      setTarget(undefined);
    } catch {
      setError(
        'Unable to stop sharing this event. Check your access and try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className='space-y-4'
      aria-labelledby='group-shared-events-heading'
    >
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <h2
          id='group-shared-events-heading'
          ref={heading}
          tabIndex={-1}
          className='font-heading text-xl font-semibold'
        >
          Upcoming events
        </h2>
        {canCreate && (
          <Button asChild>
            <Link href={`/create/group/${groupId}`}>
              <Plus data-icon='inline-start' aria-hidden />
              Create event
            </Link>
          </Button>
        )}
      </div>
      {events === undefined ? (
        <p role='status'>Loading shared events…</p>
      ) : (
        <>
          {events.page.length === 0 && (
            <p className='text-sm text-muted-foreground'>
              No upcoming events have been shared with this group.
            </p>
          )}
          <ul className='grid gap-4 sm:grid-cols-2'>
            {events.page.map(({ event, canWithdraw }) => (
              <li key={event._id} className='min-w-0'>
                <Card treatment='interactive' className='relative h-full'>
                  <CardAction asChild>
                    <Link
                      href={`/event/${event._id}/preview`}
                      className={`flex h-full flex-col gap-2 p-4 ${canWithdraw ? 'pe-14' : ''}`}
                    >
                      <h3 className='break-words font-heading font-semibold'>
                        {event.title}
                      </h3>
                      <p className='flex items-start gap-2 text-sm text-muted-foreground'>
                        <CalendarDays
                          className='mt-0.5 size-4 shrink-0'
                          aria-hidden
                        />
                        <span className='break-words'>
                          {event.chosenDateTime === null
                            ? 'Date not yet confirmed'
                            : `${new Intl.DateTimeFormat(undefined, {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                                timeZone: event.timezone,
                              }).format(
                                event.chosenDateTime
                              )} · ${event.timezone}`}
                        </span>
                      </p>
                      {event.location && (
                        <p className='flex items-start gap-2 text-sm text-muted-foreground'>
                          <MapPin
                            className='mt-0.5 size-4 shrink-0'
                            aria-hidden
                          />
                          <span className='break-words'>{event.location}</span>
                        </p>
                      )}
                    </Link>
                  </CardAction>
                  {canWithdraw && (
                    <CardActions className='absolute end-2 top-2'>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant='ghost'
                            size='icon'
                            aria-label={`Actions for ${event.title}`}
                            id={`shared-event-actions-${event._id}`}
                          >
                            <MoreHorizontal aria-hidden />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align='end'
                          onCloseAutoFocus={event => {
                            if (activeMenu.current) event.preventDefault();
                          }}
                        >
                          <DropdownMenuItem
                            onSelect={() => {
                              const trigger = document.getElementById(
                                `shared-event-actions-${event._id}`
                              );
                              activeMenu.current =
                                trigger instanceof HTMLButtonElement
                                  ? trigger
                                  : null;
                              setError('');
                              setMessage('');
                              setTarget({ id: event._id, title: event.title });
                            }}
                          >
                            Stop sharing
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </CardActions>
                  )}
                </Card>
              </li>
            ))}
          </ul>
          <div className='flex gap-2'>
            {cursor !== null && (
              <Button variant='outline' onClick={() => setCursor(null)}>
                First shared events page
              </Button>
            )}
            {!events.isDone && (
              <Button
                variant='outline'
                onClick={() => setCursor(events.nextCursor)}
              >
                Next shared events
              </Button>
            )}
          </div>
        </>
      )}
      <p role='status' className={message ? 'text-sm' : 'sr-only'}>
        {message}
      </p>
      <AlertDialog
        open={target !== undefined}
        onOpenChange={open => {
          if (!open && !busy) setTarget(undefined);
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={event => {
            event.preventDefault();
            (activeMenu.current?.isConnected
              ? activeMenu.current
              : heading.current
            )?.focus();
            activeMenu.current = null;
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Stop sharing this event?</AlertDialogTitle>
            <AlertDialogDescription className='break-words'>
              People who can access {target?.title} only through {groupName}
              will lose that access. Existing RSVPs and access people have
              separately will stay in place.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <p role='alert' className='text-sm text-error'>
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button
              variant='destructive'
              disabled={busy}
              onClick={() => void stopSharing()}
            >
              {busy ? 'Stopping sharing…' : 'Stop sharing'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
