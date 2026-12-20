'use client';

import { useParams } from 'next/navigation';
import type { Id } from '@/convex/_generated/dataModel';
import { CreateGroupEvent } from '@/features/group-events';
import { CreateWizard } from '../../components/create-wizard';

export default function Page() {
  const { groupId } = useParams<{ groupId: string }>();
  const id = groupId as Id<'groups'>;
  return (
    <CreateGroupEvent key={id} groupId={id}>
      {(name, category) => <CreateWizard group={{ id, name, category }} />}
    </CreateGroupEvent>
  );
}
