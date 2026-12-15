'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useConvexAuth, useMutation } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { useSession } from '@/lib/auth-client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function GroupGuestInvitation({ token }: { token: string }) {
  const { data: session, isPending } = useSession();
  const backend = useConvexAuth();
  const router = useRouter();
  const verify = useMutation(api.groupEvents.guestMutations.verifyPreview);
  const accept = useMutation(api.groupEvents.guestMutations.accept);
  const userId = session?.user.id;
  const [attempt, setAttempt] = useState(0);
  const key = `${userId ?? ''}:${token}:${attempt}`;
  const [verified, setVerified] = useState<{
    key: string;
    result: Awaited<ReturnType<typeof verify>>;
  }>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    if (!userId || isPending || !backend.isAuthenticated || backend.isLoading)
      return;
    let active = true;
    void verify({ token }).then(
      result => {
        if (active) setVerified({ key, result });
      },
      () => {
        if (active) setVerified({ key, result: { state: 'UNAVAILABLE' } });
      }
    );
    return () => {
      active = false;
    };
  }, [
    key,
    token,
    userId,
    isPending,
    backend.isAuthenticated,
    backend.isLoading,
    verify,
    attempt,
  ]);
  const preview = verified?.key === key ? verified.result : undefined;
  const destination = `/invite/${encodeURIComponent(token)}?kind=group-guest`;

  async function acceptInvitation() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      const result = await accept({ token });
      router.replace(`/event/${result.eventId}`);
    } catch {
      setVerified({ key, result: { state: 'UNAVAILABLE' } });
      setMessage(
        'Invitation unavailable. Check your account or ask for a new invitation.'
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <div className='container mx-auto max-w-md py-8'>
      <Card>
        <CardHeader>
          <CardTitle>Event invitation</CardTitle>
        </CardHeader>
        <CardContent className='space-y-4'>
          {isPending ? (
            <p role='status'>Checking your account…</p>
          ) : !session?.user ? (
            <>
              <p>Sign in with the account this invitation was sent to.</p>
              <Button asChild>
                <Link
                  href={`/sign-in?redirect=${encodeURIComponent(destination)}`}
                >
                  Sign in
                </Link>
              </Button>
            </>
          ) : backend.isLoading ||
            !backend.isAuthenticated ||
            preview === undefined ? (
            <p role='status'>Checking invitation…</p>
          ) : preview.state === 'UNAVAILABLE' ? (
            <>
              <p>
                Invitation unavailable. Check that you are signed in with the
                account this invitation was sent to, or ask for a new
                invitation.
              </p>
              <Button
                variant='outline'
                onClick={() => setAttempt(value => value + 1)}
              >
                Check again
              </Button>
            </>
          ) : (
            <>
              <h2 className='break-words font-heading text-lg font-semibold'>
                {preview.event.title}
              </h2>
              {preview.event.description && (
                <p className='whitespace-pre-wrap break-words'>
                  {preview.event.description}
                </p>
              )}
              {preview.event.location && (
                <p className='break-words text-muted-foreground'>
                  {preview.event.location}
                </p>
              )}
              <p className='text-sm text-muted-foreground'>
                {preview.event.chosenDateTime === null
                  ? 'Date not yet confirmed'
                  : new Intl.DateTimeFormat(undefined, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: preview.event.timezone,
                    }).format(preview.event.chosenDateTime)}
              </p>
              {preview.state === 'JOINED' ? (
                <Button asChild>
                  <Link href={`/event/${preview.event.eventId}`}>
                    View event
                  </Link>
                </Button>
              ) : (
                <>
                  <p className='text-sm text-muted-foreground'>
                    Accepting joins this event with a Pending RSVP. You can
                    respond after joining.
                  </p>
                  <Button
                    disabled={busy}
                    onClick={() => void acceptInvitation()}
                  >
                    {busy ? 'Accepting…' : 'Accept invitation'}
                  </Button>
                </>
              )}
            </>
          )}
          {message && <p role='alert'>{message}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
