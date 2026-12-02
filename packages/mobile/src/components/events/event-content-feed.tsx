import type { ReactElement } from 'react';
import {
  canCreatePosts,
  type EventPermissions,
  type EventRole,
} from '@groupi/shared/utils';
import type { Id } from 'convex/_generated/dataModel';
import { ContentFeed } from '@/components/content/content-feed';
import { NewContentButton } from '@/components/content/new-content-button';

interface EventContentFeedProps {
  eventId: Id<'events'>;
  currentPersonId: string;
  userRole: EventRole;
  eventPermissions: EventPermissions;
  header: ReactElement;
}

export function EventContentFeed({
  eventId,
  currentPersonId,
  userRole,
  eventPermissions,
  header,
}: EventContentFeedProps) {
  return (
    <ContentFeed
      parent={{ eventId }}
      currentPersonId={currentPersonId}
      userRole={userRole}
      header={header}
      newAction={
        canCreatePosts(userRole, eventPermissions) ? (
          <NewContentButton base={`/event/${eventId}`} />
        ) : null
      }
    />
  );
}
