'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { ApplicationAnswers } from '@groupi/shared/hooks';
import { ApplicationQuestionFields } from '@/components/organisms/application-question-fields';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useAction, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { createDiscordEventAdmissionHooks } from '@groupi/shared/hooks';
import type { Id } from '@/convex/_generated/dataModel';
import { authClient } from '@/lib/auth-client';
import { Button } from '@/components/ui/button';
import { UserInfoCard } from '@/components/molecules/user-info-card';
import { EventPageSkeleton } from '@/components/skeletons/event-page-skeleton';

const { useDiscordEventAdmission } = createDiscordEventAdmissionHooks(api, {
  useAction,
  useQuery,
});

type AdmissionProps = { eventId: Id<'events'>; children: ReactNode };

export function DiscordEventAdmission({ eventId, children }: AdmissionProps) {
  // Member-only queries throw for visitors. Keep existing access independent of Discord.
  const memberships = useQuery(api.events.queries.getUserEvents, {});
  if (!memberships) return <EventPageSkeleton />;
  if (memberships.events.some(({ event }) => event._id === eventId))
    return children;
  return (
    <VisitorAdmission eventId={eventId} key={memberships.userId}>
      {children}
    </VisitorAdmission>
  );
}

export function DiscordLogisticsAdmission({
  eventId,
}: {
  eventId: Id<'events'>;
}) {
  return (
    <VisitorAdmission eventId={eventId} inline>
      <Link className='text-primary underline' href={`/event/${eventId}`}>
        Open Event
      </Link>
    </VisitorAdmission>
  );
}

function VisitorAdmission({
  eventId,
  children,
  inline = false,
}: AdmissionProps & { inline?: boolean }) {
  const { preview, loading, refresh, join, apply, submitting } =
    useDiscordEventAdmission(eventId);
  const router = useRouter();
  const [linking, setLinking] = useState(false);
  const [failure, setFailure] = useState('');
  const [answers, setAnswers] = useState<ApplicationAnswers>({});
  const [applied, setApplied] = useState(false);
  const [joined, setJoined] = useState(false);
  const disabled = !loading && preview?.status === 'disabled';
  useEffect(() => {
    if (disabled && !inline) router.push('/events');
  }, [disabled, inline, router]);
  if (joined) return children;
  if (inline && loading) return <p role='status'>Checking Discord access…</p>;
  if (inline && disabled)
    return <p>You need an invitation to join this event.</p>;
  if (loading) return <EventPageSkeleton />;
  if (disabled) return <p role='status'>Redirecting to events…</p>;
  if (preview?.status === 'member') return children;
  async function link() {
    setLinking(true);
    setFailure('');
    try {
      const callbackURL = `/event/${eventId}`;
      const { error } = await authClient.linkSocial({
        provider: 'discord',
        callbackURL,
        errorCallbackURL: callbackURL,
      });
      if (error) throw error;
    } catch {
      setFailure(
        'Could not link Discord. Try again with the account you use on this server.'
      );
      setLinking(false);
    }
  }
  const unavailable = !preview || preview.status === 'unavailable';
  async function retry() {
    setFailure('');
    setApplied(false);
    try {
      await refresh();
    } catch {
      setFailure('Could not check access. Please try again.');
    }
  }
  const event = preview?.status === 'eligible' ? preview.event : null;
  const dates =
    event &&
    new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: event.timezone,
    });
  const approval = preview?.admissionMode === 'approval';
  async function submit() {
    setFailure('');
    try {
      if (approval) {
        await apply(answers);
        setApplied(true);
        return;
      }
      await join();
      setJoined(true);
    } catch {
      setFailure(
        'We couldn’t verify your request. Check your Discord access and try again.'
      );
    }
  }
  const Shell = inline ? 'div' : 'main';
  return (
    <Shell className={inline ? 'space-y-3' : 'mx-auto max-w-2xl space-y-5 p-6'}>
      {preview?.guildName && (
        <UserInfoCard
          name={preview.guildName}
          subtitle='Discord server'
          avatar={{
            src: preview.guildIcon || undefined,
            fallback: preview.guildName.slice(0, 2),
          }}
        />
      )}
      {applied || preview?.status === 'pending' ? (
        <>
          <p role='status'>Application pending review</p>
          <Link
            className='text-primary underline'
            href={`/event/${eventId}/apply`}
          >
            View application
          </Link>
        </>
      ) : event && dates ? (
        <>
          {!inline && (
            <>
              {event.imageUrl && (
                <Image
                  alt=''
                  src={event.imageUrl}
                  width={960}
                  height={480}
                  unoptimized
                  className='w-full rounded-card object-cover'
                />
              )}
              <h1 className='font-heading text-2xl font-semibold'>
                {event.title}
              </h1>
              {event.organizer && <p>Organized by {event.organizer}</p>}
              <p>
                {event.chosenDateTime == null
                  ? 'Date to be decided'
                  : dates.format(event.chosenDateTime) +
                    (event.chosenEndDateTime == null
                      ? ''
                      : ' – ' + dates.format(event.chosenEndDateTime)) +
                    ' ' +
                    event.timezone}
              </p>
              <p className='whitespace-pre-wrap break-words'>
                {event.description}
              </p>
            </>
          )}
          {approval ? (
            <form
              className='space-y-4'
              onSubmit={e => {
                e.preventDefault();
                void submit();
              }}
            >
              <p>
                Only Event reviewers can see your answers. Approval adds you as
                an Attendee with a Pending RSVP.
              </p>
              <ApplicationQuestionFields
                questions={preview?.questions ?? []}
                answers={answers}
                onChange={setAnswers}
                disabled={submitting}
              />
              <Button type='submit' disabled={submitting}>
                Request approval
              </Button>
            </form>
          ) : (
            <>
              <p>
                You’ll join as an Attendee with a Pending RSVP. Confirm
                attendance separately.
              </p>
              <Button disabled={submitting} onClick={submit}>
                Join Event
              </Button>
            </>
          )}
        </>
      ) : (
        <>
          {!inline && (
            <h1 className='font-heading text-2xl font-semibold'>
              Restricted Event
            </h1>
          )}
          {unavailable ? (
            !failure && (
              <p role='alert'>
                Discord verification is temporarily unavailable. Try again in a
                moment.
              </p>
            )
          ) : (
            <>
              <p>
                {preview.status === 'ineligible'
                  ? 'No linked account qualifies. Complete server screening or link another Discord account.'
                  : 'Link the Discord account you use on this server to check access.'}
              </p>
              <Button disabled={linking} onClick={link}>
                Link Discord
              </Button>
            </>
          )}
        </>
      )}
      {failure && <p role='alert'>{failure}</p>}
      <div className='flex flex-wrap items-center gap-4'>
        {(unavailable ||
          failure ||
          preview?.status === 'ineligible' ||
          preview?.status === 'pending' ||
          applied) && (
          <Button variant='outline' onClick={retry} disabled={submitting}>
            Try again
          </Button>
        )}
        {!inline && (
          <>
            <Link
              className='text-primary underline'
              href={`/event/${eventId}/preview`}
            >
              Other ways to join
            </Link>
            <Link className='text-primary underline' href='/events'>
              My Events
            </Link>
          </>
        )}
      </div>
    </Shell>
  );
}
