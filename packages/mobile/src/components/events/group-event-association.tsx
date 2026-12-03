import { Pressable } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { createGroupEventOrganizerHooks } from '@groupi/shared/hooks';
import { api } from 'convex/_generated/api';
import type { Id } from 'convex/_generated/dataModel';
import { Text } from '@/components/ui/text';

const { useGroupEventOrganizerContext } = createGroupEventOrganizerHooks(api, {
  useMutation,
  useQuery,
});

export function GroupEventAssociation({ eventId }: { eventId: Id<'events'> }) {
  const context = useGroupEventOrganizerContext({ eventId });
  if (!context) return null;
  const label = (
    <Text className='text-sm text-muted-foreground'>
      Group Event · {context.groupName}
    </Text>
  );
  return context.canOpenGroup ? (
    <Pressable
      className='min-h-[44px] justify-center'
      accessibilityRole='link'
      accessibilityLabel={`Open owning Group ${context.groupName}`}
      onPress={() => router.push(`/groups/${context.groupId}`)}
    >
      {label}
    </Pressable>
  ) : (
    label
  );
}
