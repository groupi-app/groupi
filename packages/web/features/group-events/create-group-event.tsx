'use client';

import { useState, type ReactNode } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { FormPageTemplate } from '@/components/templates';
import { useGroup } from '@/hooks/convex/use-groups';

export function CreateGroupEvent({
  groupId,
  children,
}: {
  groupId: Id<'groups'>;
  children: (name: string, category: 'INDEPENDENT' | 'GROUP') => ReactNode;
}) {
  const group = useGroup(groupId);
  const creation = useQuery(api.groupEvents.queries.getCreationContext, {
    groupId,
  });
  const [selected, setSelected] = useState<'INDEPENDENT' | 'GROUP'>();
  const category =
    selected ?? (group?.canShareEvents ? 'INDEPENDENT' : 'GROUP');
  const permitted =
    category === 'GROUP' ? creation?.canCreate : group?.canShareEvents;

  return (
    <FormPageTemplate
      title='Create event'
      backHref={`/groups/${groupId}`}
      backLabel='Back to group'
    >
      {group === undefined || creation === undefined ? (
        <p role='status'>Loading group…</p>
      ) : !group || !permitted ? (
        <p role='alert'>
          You don’t have permission to create events for this group.
        </p>
      ) : (
        <>
          {group.canShareEvents && creation?.canCreate && (
            <fieldset className='mb-6 space-y-3'>
              <legend className='mb-2 font-semibold'>Event type</legend>
              <label className='flex items-center gap-2'>
                <input
                  type='radio'
                  name='event-category'
                  value='INDEPENDENT'
                  checked={category === 'INDEPENDENT'}
                  onChange={() => setSelected('INDEPENDENT')}
                />
                Independent Event
              </label>
              <label className='flex items-center gap-2'>
                <input
                  type='radio'
                  name='event-category'
                  value='GROUP'
                  checked={category === 'GROUP'}
                  onChange={() => setSelected('GROUP')}
                />
                Group Event
              </label>
            </fieldset>
          )}
          {children(group.name, category)}
        </>
      )}
    </FormPageTemplate>
  );
}
