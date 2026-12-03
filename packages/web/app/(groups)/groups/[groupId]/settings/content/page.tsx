'use client';

import { useParams } from 'next/navigation';
import type { Id } from '@/convex/_generated/dataModel';
import { GroupContentSettings } from '@/features/groups';

export default function Page() {
  const { groupId } = useParams<{ groupId: Id<'groups'> }>();
  return <GroupContentSettings groupId={groupId} />;
}
