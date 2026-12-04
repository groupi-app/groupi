'use client';

import { use, type ReactNode } from 'react';
import {
  EventMemberOnly,
  EventOrganizerOnly,
} from '@/components/auth/auth-wrappers';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEventData } from '../context';
import { Button } from '@/components/ui/button';
import { EventSettingsNav } from './components/event-settings-nav';

interface EventSettingsLayoutProps {
  children: ReactNode;
  params: Promise<{ eventId: string }>;
}

export default function EventSettingsLayout({
  children,
  params,
}: EventSettingsLayoutProps) {
  const { eventId } = use(params);
  const pathname = usePathname();
  const { headerData } = useEventData();
  const role = headerData?.effectiveRole ?? headerData?.userMembership?.role;
  const canManage = role === 'ORGANIZER' || role === 'MODERATOR';
  const Access =
    pathname === `/event/${eventId}/settings/ownership`
      ? EventMemberOnly
      : EventOrganizerOnly;

  const isGroupEvent = headerData?.event.category === 'GROUP';
  const independentOnly = ['ownership', 'applications'].some(
    page => pathname === `/event/${eventId}/settings/${page}`
  );
  const unavailable = (
    <div className='container mx-auto py-8 text-center'>
      <div className='max-w-md mx-auto'>
        <h1 className='font-heading text-2xl font-bold mb-4'>
          Settings unavailable
        </h1>
        <p className='text-muted-foreground mb-6'>
          These settings are unavailable for this Event or your role.
        </p>
        <Link href={`/event/${eventId}`}>
          <Button>Return to Event</Button>
        </Link>
      </div>
    </div>
  );
  const content = (
    <div className='container min-h-screen relative md:grid md:grid-cols-[175px_1fr]'>
      <div className='hidden md:block'>
        {canManage && <EventSettingsNav eventId={eventId} />}
      </div>
      {children}
    </div>
  );
  if (isGroupEvent)
    return canManage && !independentOnly ? content : unavailable;

  return (
    <Access eventId={eventId} fallback={unavailable}>
      {content}
    </Access>
  );
}
