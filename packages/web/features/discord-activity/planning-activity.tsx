'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  activityRequest,
  ActivityRequestError,
  connectDiscord,
  type ActivityState,
  type ActivityWrite,
  type Vote,
} from './api';

const choices = [
  { status: 'YES', label: 'Yes' },
  { status: 'MAYBE', label: 'Maybe' },
  { status: 'NO', label: 'No' },
] satisfies ReadonlyArray<{ status: Vote['status']; label: string }>;

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Could not connect to Discord planning. Reopen the Activity to try again.';
}

export function PlanningActivity() {
  const [state, setState] = useState<ActivityState>();
  const [error, setError] = useState<string>();
  const [pollError, setPollError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const connection = useRef<{ token: string; signal: AbortSignal }>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let nextRead: ReturnType<typeof setTimeout>;
    let delay = 1500;
    let launchDeadline: number | undefined;
    function stop(message: string) {
      connection.current = null;
      setState(undefined);
      setPollError(message);
    }

    function launchTimedOut() {
      if (launchDeadline === undefined || Date.now() < launchDeadline)
        return false;
      stop(
        'Groupi could not start this planning session. Reopen it from the Discord App Launcher.'
      );
      return true;
    }

    async function read(token: string) {
      try {
        const result = await activityRequest(
          { action: 'read' },
          { token, signal }
        );
        if (signal.aborted) return;
        if (result.status === 'launching' && launchTimedOut()) return;
        if (result.status !== 'launching') launchDeadline = undefined;
        setState(result);
        setPollError(undefined);
        delay = 1500;
        if (result.status === 'denied') connection.current = null;
        else nextRead = setTimeout(() => void read(token), delay);
      } catch (cause) {
        if (signal.aborted) return;
        if (cause instanceof ActivityRequestError && !cause.retryable) {
          stop(errorMessage(cause));
          return;
        }
        if (launchTimedOut()) return;
        setPollError('Discord planning could not refresh. Retrying…');
        delay = Math.min(delay * 2, 30_000);
        nextRead = setTimeout(() => void read(token), delay);
      }
    }
    void connectDiscord(
      process.env.NEXT_PUBLIC_DISCORD_ACTIVITY_CLIENT_ID ?? '',
      signal
    )
      .then(token => {
        if (signal.aborted) return;
        launchDeadline = Date.now() + 15_000;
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

  async function write(payload: ActivityWrite) {
    if (!connection.current || writing.current) return;
    writing.current = true;
    setSaving(true);
    setError(undefined);
    try {
      await activityRequest(payload, connection.current);
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  return (
    <main className='mx-auto w-full max-w-2xl space-y-6 px-4 py-6 sm:px-6'>
      <h1 className='font-heading text-2xl font-semibold'>Groupi Planning</h1>
      {pollError && <p role={state ? 'status' : 'alert'}>{pollError}</p>}
      {error && state?.status !== 'ready' && (
        <p role='alert' className='text-text-error'>
          {error}
        </p>
      )}
      {((!state && !error && !pollError) || state?.status === 'launching') && (
        <p role='status'>Connecting to Discord…</p>
      )}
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
                  disabled={saving}
                  onClick={() =>
                    void write({ action: 'select', eventId: event.id })
                  }
                >
                  {event.title}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {state?.status === 'ready' && (
        <AvailabilityPoll
          state={state}
          write={write}
          saving={saving}
          error={error}
        />
      )}
      {state?.status === 'confirmed' && (
        <section className='space-y-2'>
          <h2 className='break-words text-xl font-semibold'>
            {state.event.title}
          </h2>
          <p role='status'>
            Confirmed for{' '}
            {formatDate(
              state.event.timezone,
              state.event.chosenDateTime,
              state.event.chosenEndDateTime
            )}
          </p>
        </section>
      )}
    </main>
  );
}

function formatDate(
  timeZone: string | undefined,
  dateTime: number,
  endDateTime: number | null
) {
  const options = { dateStyle: 'medium', timeStyle: 'short' } as const;
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat(undefined, {
      ...options,
      timeZone: timeZone || 'UTC',
    });
  } catch {
    format = new Intl.DateTimeFormat(undefined, {
      ...options,
      timeZone: 'UTC',
    });
  }
  return endDateTime === null
    ? format.format(dateTime)
    : format.formatRange(dateTime, endDateTime);
}

type Poll = Extract<ActivityState, { status: 'ready' }>;

function AvailabilityPoll({
  state,
  write,
  saving,
  error,
}: {
  state: Poll;
  write: (payload: ActivityWrite) => Promise<boolean | undefined>;
  saving: boolean;
  error: string | undefined;
}) {
  const [proposal, setProposal] = useState<Poll['options'][number]>();
  const currentProposal =
    state.canConfirm &&
    state.options.find(
      option =>
        option.id === proposal?.id &&
        option.isFuture &&
        option.dateTime === proposal.dateTime &&
        option.endDateTime === proposal.endDateTime
    );
  async function confirm() {
    if (!currentProposal) return;
    const confirmed = await write({
      action: 'confirm',
      optionId: currentProposal.id,
      dateTime: currentProposal.dateTime,
      endDateTime: currentProposal.endDateTime,
    });
    if (confirmed) setProposal(undefined);
  }

  return (
    <section className='space-y-3'>
      <h2 className='break-words text-xl font-semibold'>{state.event.title}</h2>
      {error && !proposal && (
        <p role='alert' className='text-text-error'>
          {error}
        </p>
      )}
      {state.options.length === 0 && <p>This event has no date options.</p>}
      <ul className='divide-y divide-border rounded-card border border-border bg-card'>
        {state.options.map(option => {
          const dateLabel = formatDate(
            state.event.timezone,
            option.dateTime,
            option.endDateTime
          );
          return (
            <li key={option.id} className='space-y-2 p-4'>
              <p className='font-semibold'>{dateLabel}</p>
              {option.summary && (
                <p aria-live='polite' className='text-sm text-muted-foreground'>
                  {option.summary.yes} yes · {option.summary.maybe} maybe ·{' '}
                  {option.summary.no} no · {option.summary.pending} pending
                </p>
              )}
              <div
                role='group'
                aria-label={`Your availability for ${dateLabel}`}
                className='flex flex-wrap gap-2'
              >
                {choices.map(({ status, label }) => (
                  <Button
                    key={status}
                    size='sm'
                    className='min-h-10'
                    variant={
                      option.ownStatus === status ? 'default' : 'outline'
                    }
                    aria-pressed={option.ownStatus === status}
                    disabled={saving || !option.canVote}
                    onClick={() =>
                      void write({
                        action: 'vote',
                        optionId: option.id,
                        status,
                      })
                    }
                  >
                    {label}
                  </Button>
                ))}
              </div>
              {state.canConfirm && option.isFuture && (
                <Button
                  variant='ghost'
                  className='min-h-10'
                  disabled={saving}
                  aria-label={`Review date ${dateLabel}`}
                  onClick={() => setProposal(option)}
                >
                  Review date
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <Dialog
        open={Boolean(proposal)}
        onOpenChange={open => {
          if (!open) setProposal(undefined);
        }}
      >
        <DialogContent preventClose={saving}>
          <DialogTitle>Confirm the event date</DialogTitle>
          {proposal && currentProposal ? (
            <DialogDescription>
              {formatDate(
                state.event.timezone,
                proposal.dateTime,
                proposal.endDateTime
              )}
              . Groupi will notify attendees and use their availability for this
              option as their RSVP.
            </DialogDescription>
          ) : (
            <DialogDescription>
              This proposal is no longer available to confirm. Close this review
              and check the current dates.
            </DialogDescription>
          )}
          {error && (
            <p role='alert' className='text-text-error'>
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              variant='outline'
              disabled={saving}
              onClick={() => setProposal(undefined)}
            >
              Cancel
            </Button>
            <Button
              disabled={saving || !currentProposal}
              onClick={() => void confirm()}
            >
              {saving ? 'Confirming…' : 'Confirm date'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
