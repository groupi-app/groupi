import { Redirect } from 'expo-router';
import { View } from 'react-native';
import { DetailScreenTemplate } from '@/components/templates/detail-screen-template';
import { Text } from '@/components/ui/text';
import { useGroup } from '@/hooks/use-groups';
import { GroupFormPolicy, GroupFormsHub } from './group-ordinary-forms';
import { GroupListPolicy, GroupListsHub } from './group-persistent-lists';
import { GroupPollPolicy, GroupPollsHub } from './group-polls';
import {
  GroupSettingsSection,
  SettingsState,
  useGroupId,
} from './group-settings-screen';

const contentSections = [
  { title: 'Forms', Policy: GroupFormPolicy, Items: GroupFormsHub },
  { title: 'Lists', Policy: GroupListPolicy, Items: GroupListsHub },
  { title: 'Polls', Policy: GroupPollPolicy, Items: GroupPollsHub },
] as const;

export function GroupContentSettingsScreen() {
  const groupId = useGroupId();
  return (
    <GroupSettingsSection
      title='Content settings'
      canOpen={group => group.canManageMembers}
    >
      {group =>
        contentSections.map(({ title, Policy, Items }) => (
          <View
            key={title}
            className='gap-4 rounded-card border border-border bg-card p-4'
          >
            <Text accessibilityRole='header' className='text-lg font-semibold'>
              {title}
            </Text>
            {group.canManageRoles ? <Policy groupId={groupId} /> : null}
            <Items groupId={groupId} />
          </View>
        ))
      }
    </GroupSettingsSection>
  );
}

export function GroupContentSettingsRedirect() {
  const groupId = useGroupId();
  const group = useGroup(groupId);
  if (group === undefined)
    return (
      <DetailScreenTemplate title='Content settings'>
        <SettingsState loading />
      </DetailScreenTemplate>
    );

  return (
    <Redirect
      href={
        group?.canManageMembers
          ? `/groups/${groupId}/settings/content`
          : `/groups/${groupId}`
      }
    />
  );
}
