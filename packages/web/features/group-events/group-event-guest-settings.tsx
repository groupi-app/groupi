'use client';

import { useRef, useState } from 'react';
import type { Id } from '@/convex/_generated/dataModel';
import { guestInvitationStatus } from '@groupi/shared/hooks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  useGroupEventGuests,
  useSetGroupEventGuestPolicy,
  useSendGroupEventGuestInvitation,
  useRevokeGroupEventGuestInvitation,
  useRetryGroupEventGuestInvitation,
} from '@/hooks/convex/use-group-event-guests';

export function GroupEventGuestSettings({
  eventId,
}: {
  eventId: Id<'events'>;
}) {
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const data = useGroupEventGuests({
    eventId,
    paginationOpts: { numItems: 20, cursor: cursors[cursors.length - 1] },
  });
  const policy = useSetGroupEventGuestPolicy();
  const send = useSendGroupEventGuestInvitation();
  const revoke = useRevokeGroupEventGuestInvitation();
  const retry = useRetryGroupEventGuestInvitation();
  const [email, setEmail] = useState('');
  const operation = useRef<{ email: string; id: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmation, setConfirmation] = useState<
    'disable' | { inviteId: Id<'groupEventGuestInvites'>; email: string } | null
  >(null);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage('');
    try {
      await action();
      setMessage(success);
    } catch {
      setMessage(
        'The change could not be completed. Check your access and try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  if (!data)
    return <p className='text-muted-foreground'>Loading external guests…</p>;

  return (
    <div className='space-y-6'>
      <div className='space-y-3'>
        <p className='text-sm text-muted-foreground'>
          Invite a named person to this Event. They verify their email and
          accept before participating.
        </p>
        <Button
          variant='outline'
          disabled={busy}
          onClick={() =>
            data.enabled
              ? setConfirmation('disable')
              : void run(
                  () => policy({ eventId, enabled: true }),
                  'External guests enabled.'
                )
          }
        >
          {data.enabled ? 'Disable external guests' : 'Allow external guests'}
        </Button>
      </div>
      {data.canInvite && (
        <form
          className='space-y-3'
          onSubmit={event => {
            event.preventDefault();
            const normalized = email.trim().toLowerCase();
            if (!operation.current || operation.current.email !== normalized)
              operation.current = {
                email: normalized,
                id: crypto.randomUUID(),
              };
            const operationId = operation.current.id;
            void run(async () => {
              await send({ eventId, email: normalized, operationId });
              setEmail('');
              operation.current = null;
              setCursors([null]);
            }, 'Invitation queued for email delivery.');
          }}
        >
          <Label htmlFor='guest-email'>Guest email</Label>
          <Input
            id='guest-email'
            type='email'
            required
            autoComplete='email'
            value={email}
            onChange={event => setEmail(event.target.value)}
            disabled={busy}
          />
          <Button type='submit' disabled={busy || !email.trim()}>
            Send invitation
          </Button>
        </form>
      )}
      <div className='divide-y divide-border'>
        {data.page.length === 0 && (
          <p className='text-sm text-muted-foreground'>No guest invitations.</p>
        )}
        {data.page.map(invite => (
          <div
            key={invite.inviteId}
            className='flex flex-wrap items-center justify-between gap-3 py-4'
          >
            <div className='min-w-0'>
              <p className='break-all font-medium'>{invite.email}</p>
              <p className='text-sm text-muted-foreground'>
                {guestInvitationStatus(invite.status, invite.delivery)}
              </p>
            </div>
            <div className='flex flex-wrap gap-2'>
              {invite.status === 'PENDING' && invite.delivery === 'FAILED' && (
                <Button
                  variant='outline'
                  disabled={busy}
                  aria-label={'Retry invitation to ' + invite.email}
                  onClick={() =>
                    void run(
                      () => retry({ eventId, inviteId: invite.inviteId }),
                      'Invitation queued for email delivery.'
                    )
                  }
                >
                  Retry email
                </Button>
              )}
              {(invite.status === 'PENDING' ||
                invite.status === 'ACCEPTED') && (
                <Button
                  variant='outline'
                  disabled={busy}
                  aria-label={'Revoke invitation for ' + invite.email}
                  onClick={() =>
                    setConfirmation({
                      inviteId: invite.inviteId,
                      email: invite.email,
                    })
                  }
                >
                  Revoke
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
      {(cursors.length > 1 || !data.isDone) && (
        <div className='flex gap-2'>
          <Button
            variant='outline'
            disabled={busy || cursors.length === 1}
            onClick={() => setCursors(previous => previous.slice(0, -1))}
          >
            Previous
          </Button>
          <Button
            variant='outline'
            disabled={busy || data.isDone}
            onClick={() =>
              setCursors(previous => [...previous, data.continueCursor])
            }
          >
            Next
          </Button>
        </div>
      )}
      {message && (
        <p role='status' className='text-sm'>
          {message}
        </p>
      )}
      <AlertDialog
        open={confirmation !== null}
        onOpenChange={open => {
          if (!open) setConfirmation(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmation === 'disable'
                ? 'Disable external guests?'
                : 'Revoke guest invitation?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmation === 'disable'
                ? 'Pending guest invitations will stop working. Outside guests will lose participation in this Event if it is ongoing or upcoming. Current Group members keep their membership access. Enabling guests again requires fresh invitations.'
                : 'Revoke the invitation for ' +
                  (confirmation && confirmation.email) +
                  '? This ends access that depends on this invitation. Completed Event history follows the existing history rules.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const chosen = confirmation;
                setConfirmation(null);
                if (chosen === 'disable')
                  void run(
                    () =>
                      policy({
                        eventId,
                        enabled: false,
                        confirmGuestRemoval: true,
                      }),
                    'External guests disabled.'
                  );
                else if (chosen)
                  void run(
                    () => revoke({ eventId, inviteId: chosen.inviteId }),
                    'Guest invitation revoked.'
                  );
              }}
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
