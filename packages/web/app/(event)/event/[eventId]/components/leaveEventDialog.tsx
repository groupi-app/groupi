'use client';
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { useLeaveEvent } from '@/hooks/mutations/use-leave-event';
import { useState } from 'react';
import { Id } from '@/convex/_generated/dataModel';

export function LeaveEventDialog({
  eventId,
  isGroupEvent = false,
}: {
  eventId: Id<'events'>;
  isGroupEvent?: boolean;
}) {
  const router = useRouter();
  const leaveEvent = useLeaveEvent();
  const [isLeaving, setIsLeaving] = useState(false);

  const handleLeave = async () => {
    setIsLeaving(true);
    try {
      router.push('/events');
      await leaveEvent(eventId);
      toast.success('You have left the event.');
    } catch {
      toast.error('Unable to leave the event.');
    } finally {
      setIsLeaving(false);
    }
  };

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Leave Event?</DialogTitle>
        <DialogDescription>
          {isGroupEvent
            ? 'Leave this Event and remove your RSVP and named Event roles? Your Group membership and any Group manager access will stay unchanged.'
            : 'Are you sure you want to leave this event? If you wish to rejoin, you will need to be re-invited.'}
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <div className='flex items-center justify-end gap-2'>
          <DialogClose asChild>
            <Button variant='ghost' disabled={isLeaving}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            onClick={handleLeave}
            variant='destructive'
            disabled={isLeaving}
          >
            {isLeaving ? 'Leaving...' : 'Leave'}
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  );
}
