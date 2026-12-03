'use client';
import { use } from 'react';
import type { Id } from '@/convex/_generated/dataModel';
import { SettingsPageTemplate } from '@/components/templates';
import { GroupEventGuestSettings } from '@/features/group-events';
import { useEventData } from '../../context';

export default function EventGuestSettingsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = use(params);
  const { headerData } = useEventData();
  const allowed =
    headerData?.event.category === 'GROUP' &&
    headerData.effectiveRole === 'ORGANIZER';
  return (
    <SettingsPageTemplate
      title='External guests'
      backHref={'/event/' + eventId + '/settings'}
      backLabel='Event settings'
    >
      {allowed ? (
        <GroupEventGuestSettings eventId={eventId as Id<'events'>} />
      ) : (
        <p>Guest settings are unavailable for this Event.</p>
      )}
    </SettingsPageTemplate>
  );
}
