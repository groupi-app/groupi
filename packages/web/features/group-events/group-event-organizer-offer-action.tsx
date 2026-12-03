'use client';

import { useMutation, useQuery } from 'convex/react';
import { createGroupEventOrganizerHooks } from '@groupi/shared/hooks';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { Icons } from '@/components/icons';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

const { useGroupEventOrganizerOfferAction } = createGroupEventOrganizerHooks(
  api,
  { useMutation, useQuery }
);

export function GroupEventOrganizerOfferAction({
  eventId,
  recipientId,
  name,
}: {
  eventId: Id<'events'>;
  recipientId: Id<'persons'>;
  name: string;
}) {
  const { context, createOffer, busy, message, error } =
    useGroupEventOrganizerOfferAction({ eventId });
  if (!context?.isManager) return null;
  return (
    <div className='space-y-1'>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size='icon'
            variant='outline'
            disabled={busy}
            aria-label={`Offer Organizer role to ${name}`}
            onClick={() => void createOffer(recipientId)}
          >
            <Icons.crown aria-hidden='true' />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Offer Organizer role</TooltipContent>
      </Tooltip>
      {message && (
        <p role='status' className='text-xs text-muted-foreground'>
          {message}
        </p>
      )}
      {error && (
        <p role='alert' className='text-xs text-destructive'>
          {error}
        </p>
      )}
    </div>
  );
}
