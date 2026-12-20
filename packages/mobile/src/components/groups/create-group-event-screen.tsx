import { View } from 'react-native';
import { router } from 'expo-router';
import type { Id } from 'convex/_generated/dataModel';
import { CreateEventWizard } from '@/components/create-event/create-event-wizard';
import { DetailScreenTemplate } from '@/components/templates/detail-screen-template';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useGroup, useGroupEventCreationContext } from '@/hooks/use-groups';

export function CreateGroupEventScreen({ groupId }: { groupId: Id<'groups'> }) {
  const group = useGroup(groupId);
  const creation = useGroupEventCreationContext(groupId);

  function returnToGroup() {
    if (router.canGoBack()) router.back();
    else router.replace(`/groups/${groupId}`);
  }

  if (
    group &&
    creation !== undefined &&
    (group.canShareEvents || creation?.canCreate)
  ) {
    return (
      <CreateEventWizard
        group={{
          id: groupId,
          name: group.name,
          canShare: group.canShareEvents,
          canCreateGroupEvent: creation?.canCreate ?? false,
        }}
        onExit={returnToGroup}
      />
    );
  }

  return (
    <DetailScreenTemplate title='Create event'>
      <View className='gap-4 py-5'>
        {group === undefined || creation === undefined ? (
          <Text accessibilityLiveRegion='polite'>Loading group…</Text>
        ) : (
          <Text accessibilityRole='alert'>
            You don’t have permission to create events for this group.
          </Text>
        )}
        {!router.canGoBack() && (
          <Button variant='outline' onPress={returnToGroup}>
            Back to group
          </Button>
        )}
      </View>
    </DetailScreenTemplate>
  );
}
