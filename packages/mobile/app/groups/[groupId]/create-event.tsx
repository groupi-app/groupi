import { useLocalSearchParams } from 'expo-router';
import type { Id } from 'convex/_generated/dataModel';
import { CreateGroupEventScreen } from '@/components/groups/create-group-event-screen';

export default function Screen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  return (
    <CreateGroupEventScreen key={groupId} groupId={groupId as Id<'groups'>} />
  );
}
