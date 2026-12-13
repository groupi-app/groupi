'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { activityRequest, connectDiscord, type ActivityState } from './api';

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Could not connect to Discord planning. Reopen the Activity to try again.';
}

export function PlanningActivity() {
  const [state, setState] = useState<ActivityState>();
  const [error, setError] = useState<string>();
  const [selecting, setSelecting] = useState(false);
  const connection = useRef<{ token: string; signal: AbortSignal }>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let nextRead: ReturnType<typeof setTimeout>;
    async function read(token: string) {
      try {
        const result = await activityRequest(
          { action: 'read' },
          { token, signal }
        );
        if (signal.aborted) return;
        setState(result);
        if (result.status !== 'denied') {
          nextRead = setTimeout(() => void read(token), 1500);
        }
      } catch (cause) {
        if (!signal.aborted) {
          setState(undefined);
          setError(errorMessage(cause));
        }
      }
    }
    void connectDiscord(
      process.env.NEXT_PUBLIC_DISCORD_ACTIVITY_CLIENT_ID ?? '',
      signal
    )
      .then(token => {
        connection.current = { token, signal };
        return read(token);
      })
      .catch(cause => {
        if (!signal.aborted) setError(errorMessage(cause));
      });
    return () => {
      controller.abort();
      connection.current = null;
      clearTimeout(nextRead);
    };
  }, []);

  async function select(eventId: string) {
    if (!connection.current) return;
    setSelecting(true);
    setError(undefined);
    try {
      await activityRequest({ action: 'select', eventId }, connection.current);
    } catch (cause) {
      setError(errorMessage(cause));
      setSelecting(false);
    }
  }

  return (
    <main className='mx-auto w-full max-w-2xl space-y-6 px-4 py-6 sm:px-6'>
      <h1 className='font-heading text-2xl font-semibold'>Groupi Planning</h1>
      {error && (
        <p role='alert' className='text-text-error'>
          {error}
        </p>
      )}
      {!state && !error && <p role='status'>Connecting to Discord…</p>}
      {state?.status === 'denied' && <p role='status'>{state.message}</p>}
      {state?.status === 'waiting' && (
        <p role='status'>Waiting for the starter to choose an event.</p>
      )}
      {state?.status === 'select' && (
        <section className='space-y-3'>
          <h2 className='text-lg font-semibold'>Choose an event</h2>
          {state.events.length === 0 && (
            <p>You have no events collecting availability.</p>
          )}
          <ul className='space-y-2'>
            {state.events.map(event => (
              <li key={event.id}>
                <Button
                  className='h-auto min-h-10 w-full justify-start whitespace-normal text-left'
                  variant='outline'
                  disabled={selecting}
                  onClick={() => void select(event.id)}
                >
                  {event.title}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {state?.status === 'ready' && <AvailabilityTotals state={state} />}
    </main>
  );
}

function AvailabilityTotals({
  state,
}: {
  state: Extract<ActivityState, { status: 'ready' }>;
}) {
  const format = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: state.event.timezone || 'UTC',
  });
  return (
    <section className='space-y-3'>
      <h2 className='break-words text-xl font-semibold'>{state.event.title}</h2>
      <ul className='divide-y divide-border rounded-card border border-border bg-card'>
        {state.options.map(option => (
          <li key={option.id} className='space-y-1 p-4'>
            <p className='font-semibold'>
              {option.endDateTime === null
                ? format.format(option.dateTime)
                : format.formatRange(option.dateTime, option.endDateTime)}
            </p>
            <p className='text-sm text-muted-foreground'>
              {option.summary.yes} yes · {option.summary.maybe} maybe ·{' '}
              {option.summary.no} no · {option.summary.pending} pending
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
