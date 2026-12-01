'use client';

import { useParams } from 'next/navigation';
import type { Id } from '@/convex/_generated/dataModel';
import { CreateGroupEvent } from '@/features/group-events';

export default function Page() {
  const { groupId } = useParams<{ groupId: string }>();
  return <CreateGroupEvent key={groupId} groupId={groupId as Id<'groups'>} />;
}
