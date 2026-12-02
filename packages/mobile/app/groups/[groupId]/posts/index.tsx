import { Redirect, useLocalSearchParams } from 'expo-router';

export default function GroupPostsIndex() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  return <Redirect href={`/groups/${groupId}`} />;
}
