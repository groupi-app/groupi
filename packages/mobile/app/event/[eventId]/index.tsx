import { View } from 'react-native';
import { useGlobalUser } from '@/context/global-user-context';
import { GroupEventHistoryBoundary } from '@/components/events/group-event-history-boundary';
import { SafeAreaView } from '@/components/ui/safe-area-view';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from 'convex/react';
import { api } from 'convex/_generated/api';
import type { Id } from 'convex/_generated/dataModel';

import { useEventAddons } from '@/hooks/use-addons';
import { canRoleViewAttendeeList } from '@/lib/event-access-policy';
import { canInviteMembers } from '@groupi/shared/utils';

import { EventOwnershipTransfer } from '@/components/events/event-ownership-transfer';
import { GroupEventOrganizerInvitation } from '@/components/events/group-event-organizer-invitation';
import { EventHeader } from '@/components/events/event-header';
import { MemberList } from '@/components/events/member-list';
import { EventContentFeed } from '@/components/events/event-content-feed';
import { EventDetailSkeleton } from '@/components/events/event-detail-skeleton';
import {
  EventPlanningFeatures,
  EventParticipationFeatures,
} from '@/components/addons/event-features';
import { BackButton } from '@/components/ui/back-button';
import { EmptyState } from '@/components/ui/empty-state';

export default function EventDetailRoute() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const { session } = useGlobalUser();
  return (
    <GroupEventHistoryBoundary
      key={`${eventId}:${session?.user.id ?? ''}`}
      eventId={eventId}
    >
      <EventDetailScreen />
    </GroupEventHistoryBoundary>
  );
}

export function EventDetailScreen() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const typedEventId = eventId as Id<'events'>;

  const headerData = useQuery(api.events.queries.getEventHeader, {
    eventId: typedEventId,
  });
  const role = headerData?.effectiveRole ?? headerData?.userMembership?.role;
  const canViewMembers = canRoleViewAttendeeList(
    role,
    headerData?.permissions.viewAttendeeList
  );
  const membersData = useQuery(
    api.events.queries.getEventAttendeesData,
    canViewMembers ? { eventId: typedEventId } : 'skip'
  );
  const addons = useEventAddons(eventId);
  const permissions = {
    canManage: role === 'ORGANIZER' || role === 'MODERATOR',
    canDelete: role === 'ORGANIZER',
    canEdit: role === 'ORGANIZER' || role === 'MODERATOR',
    role,
  };

  const isLoading = headerData === undefined;

  if (isLoading) {
    return (
      <SafeAreaView className='flex-1 bg-background'>
        <View className='flex-row items-center px-4 py-3'>
          <BackButton />
        </View>
        <EventDetailSkeleton />
      </SafeAreaView>
    );
  }

  if (!headerData) {
    return (
      <SafeAreaView className='flex-1 bg-background'>
        <View className='flex-row items-center px-4 py-3'>
          <BackButton />
        </View>
        <EmptyState
          icon='calendar-outline'
          title='Event not found'
          description='This event may have been deleted or you may no longer have access.'
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className='flex-1 bg-background'>
      <EventContentFeed
        eventId={typedEventId}
        currentPersonId={headerData.viewerPersonId}
        userRole={headerData.effectiveRole}
        eventPermissions={headerData.permissions}
        header={
          <View>
            <EventHeader
              headerData={headerData}
              permissions={permissions}
              eventId={eventId}
            />
            {headerData.event.category === 'GROUP' &&
            headerData.userMembership ? (
              <GroupEventOrganizerInvitation
                eventId={typedEventId}
                personId={headerData.viewerPersonId}
              />
            ) : null}

            {headerData.userMembership && addons ? (
              <EventPlanningFeatures addons={addons} eventId={eventId} />
            ) : null}

            {canViewMembers && membersData ? (
              <MemberList
                members={membersData}
                eventId={eventId}
                canManage={permissions?.canManage ?? false}
                canInvite={canInviteMembers(
                  headerData.effectiveRole,
                  headerData.permissions
                )}
              />
            ) : null}

            {headerData.userMembership &&
            headerData.event.category !== 'GROUP' ? (
              <EventOwnershipTransfer
                eventId={typedEventId}
                personId={headerData.viewerPersonId}
                members={membersData?.event.memberships ?? []}
              />
            ) : null}

            {headerData.userMembership && addons && addons.length > 0 ? (
              <EventParticipationFeatures addons={addons} eventId={eventId} />
            ) : null}
          </View>
        }
      />
    </SafeAreaView>
  );
}
