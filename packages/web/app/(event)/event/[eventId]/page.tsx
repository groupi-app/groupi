'use client';

import {
  EventPlanningFeatures,
  EventContentFeatures,
} from '@/features/addons/runtime';
import { EventHeader } from './components/event-header';
import { MemberList } from './components/member-list';
import { PostFeed } from './components/post-feed';
import { useEventData } from './context';
import { EventPageSkeleton } from '@/components/skeletons';
import { DetailPageTemplate } from '@/components/templates/detail-page-template';
import { GroupEventOrganizerInvitation } from '@/features/group-events';

export default function EventPage() {
  const { headerData, membersData, isLoading } = useEventData();

  // The parent owns resolved not-found/nonmember redirection.
  if (
    headerData !== undefined &&
    !headerData?.userMembership &&
    !headerData?.effectiveRole
  )
    return null;

  if (isLoading || headerData === undefined || membersData === undefined) {
    return <EventPageSkeleton />;
  }
  const permissions = headerData.permissions;

  return (
    <DetailPageTemplate header={<EventHeader data={headerData} />}>
      {headerData.event.category === 'GROUP' && headerData.userMembership && (
        <GroupEventOrganizerInvitation
          eventId={headerData.event._id}
          personId={headerData.viewerPersonId}
        />
      )}
      {headerData.userMembership && <EventPlanningFeatures data={headerData} />}
      {membersData && (
        <MemberList data={membersData} permissions={permissions} />
      )}
      {headerData.userMembership && <EventContentFeatures data={headerData} />}
      <PostFeed data={headerData} members={membersData?.event.memberships} />
    </DetailPageTemplate>
  );
}
