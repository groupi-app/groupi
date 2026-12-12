'use client';

import { useRouter } from 'next/navigation';
import { GroupEventHistoryBoundary } from '@/features/group-events/history';
import { useSession } from '@/lib/auth-client';
import { useEffect, use } from 'react';
import { Id } from '@/convex/_generated/dataModel';
import { EventDataProvider, useEventData } from './context';
import { EventAddonGate } from '@/features/addons/gating';
import { EventSettingsDraftProvider } from '@/features/event-settings';
import { EventPageSkeleton } from '@/components/skeletons/event-page-skeleton';

interface EventLayoutProps {
  children: React.ReactNode;
  params: Promise<{ eventId: string }>;
}

/**
 * Layout for individual event pages.
 * - Provides all event data via EventDataProvider context
 * - Data is fetched once and shared across all child pages
 * - No more skeleton flashes when navigating between event pages
 * - Authentication is handled by the parent (event) layout
 */
export default function EventIdLayout({ children, params }: EventLayoutProps) {
  const { eventId } = use(params);
  const { data: session } = useSession();

  return (
    <GroupEventHistoryBoundary
      key={`${eventId}:${session?.user.id ?? ''}`}
      eventId={eventId}
    >
      <EventDataProvider eventId={eventId}>
        <EventLayoutContent eventId={eventId}>{children}</EventLayoutContent>
      </EventDataProvider>
    </GroupEventHistoryBoundary>
  );
}

/**
 * Inner component that can access the EventDataProvider context.
 * Handles membership checking, addon gating, and redirects.
 */
function EventLayoutContent({
  children,
  eventId,
}: {
  children: React.ReactNode;
  eventId: string;
}) {
  const router = useRouter();
  const { headerData, isLoading } = useEventData();
  const isMember = headerData?.userMembership != null;
  const role = headerData?.effectiveRole ?? headerData?.userMembership?.role;
  const actorId =
    headerData?.viewerPersonId ?? headerData?.userMembership?.person._id;
  const hasEventAccess = isMember || Boolean(role && actorId);
  const eventNotFound = headerData === null;

  useEffect(() => {
    // If event doesn't exist or user is not a member, redirect to events
    if (!isLoading && (eventNotFound || !hasEventAccess)) {
      router.push('/events');
    }
  }, [isLoading, hasEventAccess, eventNotFound, router]);

  if (eventNotFound || (headerData !== undefined && !hasEventAccess)) {
    return <p role='status'>Redirecting to events…</p>;
  }
  if (isLoading) return <EventPageSkeleton />;

  return (
    <EventAddonGate eventId={eventId as Id<'events'>}>
      <EventSettingsDraftProvider
        actorId={actorId!}
        eventId={eventId as Id<'events'>}
        enabled={role === 'ORGANIZER' || role === 'MODERATOR'}
      >
        {children}
      </EventSettingsDraftProvider>
    </EventAddonGate>
  );
}
