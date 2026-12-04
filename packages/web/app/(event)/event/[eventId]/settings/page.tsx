'use client';
import { useEventData } from '../context';
import { EventDeleteCard } from './components/event-delete-card';

import { useEffect, useState, use } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getEventSettingsNav } from '@/config/event-settings';
import { SettingsPageTemplate } from '@/components/templates';
import { Icons } from '@/components/icons';
import { cn } from '@/lib/utils';

export default function EventSettingsPage(props: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = use(props.params);
  const router = useRouter();
  const [isMobile, setIsMobile] = useState<boolean | null>(null);
  const { headerData } = useEventData();
  const headerReady = Boolean(headerData);
  const isGroupEvent = headerData?.event.category === 'GROUP';
  const canManageGuests =
    isGroupEvent && headerData.effectiveRole === 'ORGANIZER';
  const personalRole = headerData?.userMembership?.role;
  const personalManager =
    personalRole === 'ORGANIZER' || personalRole === 'MODERATOR';
  const navItems = getEventSettingsNav(eventId, {
    isGroupEvent,
    canManageGuests,
  }).filter(item => personalManager || item.title === 'External guests');

  useEffect(() => {
    const checkMobile = () => {
      const isSmallScreen = window.innerWidth < 768;
      setIsMobile(isSmallScreen);

      if (!isSmallScreen && headerReady) {
        router.replace(
          `/event/${eventId}/settings/${!personalManager && canManageGuests ? 'guests' : 'details'}`
        );
      }
    };

    checkMobile();
    window.addEventListener('resize', checkMobile, { passive: true });

    return () => {
      window.removeEventListener('resize', checkMobile);
    };
  }, [router, eventId, personalManager, canManageGuests, headerReady]);

  if (isMobile === null || !isMobile) {
    return null;
  }

  return (
    <SettingsPageTemplate
      title='Event Settings'
      description='Choose a category'
      backHref={`/event/${eventId}`}
      backLabel='Event'
      showMobileBack={true}
    >
      <nav className='flex flex-col gap-2'>
        {navItems.map(item => {
          const Icon = Icons[item.icon];
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex items-center justify-between w-full rounded-card p-4',
                'bg-card hover:bg-accent/80 transition-colors',
                'border border-border'
              )}
            >
              <div className='flex items-center gap-3'>
                <Icon className='h-5 w-5 text-muted-foreground' />
                <span className='font-medium'>{item.title}</span>
              </div>
              <Icons.forward className='h-5 w-5 text-muted-foreground' />
            </Link>
          );
        })}
      </nav>
      {personalManager && (
        <div className='mt-6'>
          <EventDeleteCard />
        </div>
      )}
    </SettingsPageTemplate>
  );
}
