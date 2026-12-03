'use client';

import { Component, type ReactNode } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import {
  createEventHistoryHooks,
  isEventHistoryAccessError,
} from '@groupi/shared/hooks';
import { EventPageSkeleton } from '@/components/skeletons/event-page-skeleton';
import { DetailPageTemplate } from '@/components/templates/detail-page-template';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

const { useReadOnlyEventHistory } = createEventHistoryHooks(api, { useQuery });

function EventHistory({ eventId, error }: { eventId: string; error: Error }) {
  const history = useReadOnlyEventHistory({ eventId: eventId as Id<'events'> });
  if (history === undefined) return <EventPageSkeleton />;
  if (!history) throw error;
  const event = history.event;
  return (
    <DetailPageTemplate
      header={
        <h1 className='font-heading text-3xl font-semibold'>{event.title}</h1>
      }
    >
      <p className='text-muted-foreground'>
        Completed Event · Read-only history
      </p>
      {history.formerGroupName && (
        <p className='text-muted-foreground'>
          Former Group · {history.formerGroupName}
        </p>
      )}
      {event.chosenDateTime !== null && (
        <p>
          {new Date(event.chosenDateTime).toLocaleString(undefined, {
            timeZone: event.timezone,
          })}
        </p>
      )}
      {event.location && <p>{event.location}</p>}
      {event.description && (
        <p className='whitespace-pre-wrap break-words'>{event.description}</p>
      )}
      <Button asChild variant='outline'>
        <Link href='/events'>Back to events</Link>
      </Button>
    </DetailPageTemplate>
  );
}

export class GroupEventHistoryBoundary extends Component<
  { eventId: string; children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    if (!isEventHistoryAccessError(this.state.error)) throw this.state.error;
    return (
      <EventHistory eventId={this.props.eventId} error={this.state.error} />
    );
  }
}
