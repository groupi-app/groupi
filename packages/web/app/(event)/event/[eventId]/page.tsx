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

export default function EventPage() {
  const { headerData, membersData, isLoading } = useEventData();

  // The parent owns resolved not-found/nonmember redirection.
  if (headerData !== undefined && !headerData?.userMembership) return null;

  if (isLoading || headerData === undefined || membersData === undefined) {
    return <EventPageSkeleton />;
  }
  const permissions = headerData.permissions;

  return (
    <DetailPageTemplate header={<EventHeader data={headerData} />}>
      <EventPlanningFeatures data={headerData} />
      {membersData && (
        <MemberList data={membersData} permissions={permissions} />
      )}
      <EventContentFeatures data={headerData} />
      <PostFeed data={headerData} members={membersData?.event.memberships} />
    </DetailPageTemplate>
  );
}
