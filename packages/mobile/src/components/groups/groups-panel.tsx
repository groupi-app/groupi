import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCSSVariable } from 'uniwind';
import { TabBarFilter } from '@/components/molecules/tab-bar-filter';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Text } from '@/components/ui/text';
import { Button } from '@/components/ui/button';
import { useCreateGroup, useGroups } from '@/hooks/use-groups';
import { useMyGroupInvites } from '@/hooks/use-group-invitations';
import { GroupForm } from './group-form';
import { GroupInviteInbox } from './group-invitation-panels';
import { GroupPageControls } from './group-page-controls';

export function GroupsPanel() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const activeTab = tab === 'invited' ? 'invited' : 'groups';
  const pending = useMyGroupInvites({ numItems: 100, cursor: null }, 'PENDING');
  const actionableCount =
    pending?.page.filter(invite => invite.available).length ?? 0;
  const countLabel =
    actionableCount > 0 && pending
      ? ` (${actionableCount}${pending.isDone ? '' : '+'})`
      : '';

  return (
    <View className='flex-1'>
      <TabBarFilter
        tabs={[
          { key: 'groups', label: 'Your groups' },
          { key: 'invited', label: `Invited${countLabel}` },
        ]}
        activeTab={activeTab}
        onTabChange={key =>
          router.setParams({ tab: key === 'invited' ? 'invited' : undefined })
        }
        stretch
      />
      <ScrollView
        key={activeTab}
        className='flex-1'
        keyboardShouldPersistTaps='handled'
        contentContainerClassName='gap-4 p-4'
      >
        {activeTab === 'invited' ? <GroupInviteInbox /> : <YourGroups />}
      </ScrollView>
    </View>
  );
}

function YourGroups() {
  const [creating, setCreating] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const groups = useGroups({ numItems: 20, cursor });
  const createGroup = useCreateGroup();
  const mutedColor = String(
    useCSSVariable('--color-muted-foreground') ?? 'transparent'
  );

  if (creating) {
    return (
      <GroupForm
        onCancel={() => setCreating(false)}
        onSave={async identity => {
          const groupId = await createGroup({
            name: identity.name,
            description: identity.description || undefined,
            image: identity.image || undefined,
          });
          setCreating(false);
          router.push(`/groups/${groupId}`);
        }}
      />
    );
  }

  return (
    <View className='gap-4'>
      <Button
        accessibilityLabel='Create group'
        onPress={() => setCreating(true)}
        className='self-start'
      >
        Create group
      </Button>
      {groups === undefined ? (
        <ActivityIndicator accessibilityLabel='Loading Groups' />
      ) : groups.page.length === 0 ? (
        <View className='gap-2 rounded-card border border-border bg-card p-6'>
          <Text className='text-lg font-semibold text-foreground'>
            {cursor ? 'No groups on this page' : 'No groups yet'}
          </Text>
          <Text className='text-muted-foreground'>
            {cursor
              ? 'Return to the first page to view your groups.'
              : 'Create a group or check the Invited tab for invitations.'}
          </Text>
        </View>
      ) : (
        groups.page.map(group => (
          <Pressable
            key={group._id}
            accessibilityRole='link'
            accessibilityLabel={group.name}
            onPress={() => router.push(`/groups/${group._id}`)}
            className='flex-row items-center gap-3 rounded-card border border-border bg-card p-4 active:bg-muted'
          >
            <Avatar alt='' className='size-12'>
              {group.image && <AvatarImage source={{ uri: group.image }} />}
              <AvatarFallback>
                <Text className='font-semibold text-primary-foreground'>
                  {group.name.slice(0, 1)}
                </Text>
              </AvatarFallback>
            </Avatar>
            <View className='min-w-0 flex-1 gap-1'>
              <Text className='text-base font-semibold text-foreground'>
                {group.name}
              </Text>
              {group.description && (
                <Text
                  className='text-sm text-muted-foreground'
                  numberOfLines={2}
                >
                  {group.description}
                </Text>
              )}
            </View>
            <Ionicons name='chevron-forward' size={18} color={mutedColor} />
          </Pressable>
        ))
      )}
      <GroupPageControls
        page={groups}
        cursor={cursor}
        onPage={setCursor}
        label='groups'
      />
    </View>
  );
}
