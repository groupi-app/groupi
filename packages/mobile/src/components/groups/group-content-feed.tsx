import type { ReactElement } from 'react';
import type { Id } from 'convex/_generated/dataModel';
import { useGlobalUser } from '@/context/global-user-context';
import { useGroup } from '@/hooks/use-groups';
import { ContentFeed } from '@/components/content/content-feed';
import { GroupNewContentButton } from '@/components/content/new-content-button';

export function GroupContentFeed({
  groupId,
  header,
}: {
  groupId: Id<'groups'>;
  header?: ReactElement;
}) {
  const group = useGroup(groupId);
  const { person } = useGlobalUser();
  if (!group || group.joiningQuestionnaire?.canAccessMemberContent === false)
    return null;
  return (
    <ContentFeed
      parent={{ groupId }}
      currentPersonId={person?._id ?? ''}
      userRole={group.viewerRole}
      header={header}
      newAction={<GroupNewContentButton groupId={groupId} />}
    />
  );
}
