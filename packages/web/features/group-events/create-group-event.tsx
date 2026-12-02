'use client';

import type { ReactNode } from 'react';
import type { Id } from '@/convex/_generated/dataModel';
import { FormPageTemplate } from '@/components/templates';
import { useGroup } from '@/hooks/convex/use-groups';

export function CreateGroupEvent({
  groupId,
  children,
}: {
  groupId: Id<'groups'>;
  children: (name: string) => ReactNode;
}) {
  const group = useGroup(groupId);

  return (
    <FormPageTemplate
      title='Create event'
      backHref={`/groups/${groupId}`}
      backLabel='Back to group'
    >
      {group === undefined ? (
        <p role='status'>Loading group…</p>
      ) : !group?.canShareEvents ? (
        <p role='alert'>
          You don’t have permission to create events for this group.
        </p>
      ) : (
        children(group.name)
      )}
    </FormPageTemplate>
  );
}
