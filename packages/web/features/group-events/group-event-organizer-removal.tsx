'use client';
import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { createGroupEventOrganizerHooks } from '@groupi/shared/hooks';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
const { useGroupEventOrganizerRemoval } = createGroupEventOrganizerHooks(api, {
  useMutation,
  useQuery,
});
export function GroupEventOrganizerRemoval({
  eventId,
  personId,
  name,
}: {
  eventId: Id<'events'>;
  personId?: Id<'persons'>;
  name?: string;
}) {
  const action = useGroupEventOrganizerRemoval({ eventId });
  const [open, setOpen] = useState(false);
  if (
    personId
      ? !action.context?.isManager
      : action.context?.namedRole !== 'ORGANIZER'
  )
    return null;
  const label = personId ? 'Remove Organizer role' : 'Resign Organizer role';
  return (
    <div className='space-y-1'>
      <Button
        variant='ghost'
        disabled={action.busy}
        aria-label={personId ? `${label} from ${name}` : label}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>{label}?</DialogTitle>
          <DialogDescription>
            Event participation and RSVP will stay unchanged. Group managers
            keep their management access.
          </DialogDescription>
          <DialogFooter>
            <Button
              variant='ghost'
              disabled={action.busy}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              disabled={action.busy}
              onClick={async () => {
                await action.remove(personId);
              }}
            >
              {action.busy ? 'Saving…' : label}
            </Button>
          </DialogFooter>
          {action.error && <p role='alert'>{action.error}</p>}
          {action.message && <p role='status'>{action.message}</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
