import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useCSSVariable } from 'uniwind';
import type { Id } from 'convex/_generated/dataModel';
import { DetailScreenTemplate } from '@/components/templates/detail-screen-template';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { showConfirmDialog } from '@/components/ui/confirm-dialog';
import { Text } from '@/components/ui/text';
import { useDeleteGroup, useGroup, useUpdateGroup } from '@/hooks/use-groups';
import { GroupApplicationReviewScreen } from './group-application-review-screen';
import { GroupApplicationSettings } from './group-application-settings';
import { GroupDiscordConnect } from './group-discord-connect';
import { GroupDiscordSettings } from './group-discord-settings';
import { GroupEventSharingPolicy } from './group-event-sharing-policy';
import { GroupForm } from './group-form';
import { GroupLeaveControl } from './group-leave-control';
import { GroupOwnershipTransfer } from './group-ownership-transfer';

type Group = NonNullable<ReturnType<typeof useGroup>>;

function useGroupId() {
  return useLocalSearchParams<{ groupId: Id<'groups'> }>().groupId;
}

function canManage(group: Group) {
  return (
    group.canManageIdentity ||
    group.canManageMembers ||
    group.canManageInvitations
  );
}

function settingsLinks(group: Group) {
  const links = [
    {
      label: 'Details',
      description: 'Name, image, and description',
      path: 'settings/details',
      icon: 'create-outline',
      show: group.canManageIdentity,
    },
    {
      label: 'Your membership',
      description: 'Your answers, Discord access, and leaving',
      path: 'settings/membership',
      icon: 'person-outline',
      show: true,
    },
    {
      label: 'Admissions',
      description: 'Review and manage Group applications',
      path: 'settings/admissions',
      icon: 'enter-outline',
      show: group.canManageMembers,
    },
    {
      label: 'Invitations',
      description: 'Invite and manage invitations',
      path: 'invitations',
      icon: 'mail-outline',
      show: group.canManageInvitations,
    },
    {
      label: 'Questionnaire',
      description: group.canManageRoles
        ? 'Manage Group onboarding'
        : 'Review private questionnaire answers',
      path: group.canManageRoles
        ? 'questionnaire/settings'
        : 'questionnaire/answers',
      icon: 'list-outline',
      show: group.canManageMembers,
    },
    {
      label: 'Add-ons',
      description: 'Manage Discord, forms, polls, and lists',
      path: 'settings/addons',
      icon: 'extension-puzzle-outline',
      show: group.canManageMembers,
    },
    {
      label: 'Ownership & safety',
      description: 'Ownership, moderation, and deletion',
      path: 'settings/ownership',
      icon: 'shield-checkmark-outline',
      show: group.canManageMembers,
    },
  ] as const;
  return links.filter(item => item.show);
}

export function GroupSettingsScreen() {
  const groupId = useGroupId();
  const group = useGroup(groupId);
  const iconColor = String(
    useCSSVariable('--color-muted-foreground') ?? 'transparent'
  );

  if (!group || !canManage(group))
    return (
      <DetailScreenTemplate title='Group settings'>
        <SettingsState loading={group === undefined} />
      </DetailScreenTemplate>
    );

  const links = settingsLinks(group);
  return (
    <DetailScreenTemplate title='Group settings'>
      <View className='mt-4 overflow-hidden rounded-card border border-border bg-card'>
        {links.map((item, index) => (
          <Pressable
            key={item.path}
            accessibilityRole='button'
            accessibilityLabel={item.label}
            accessibilityHint={item.description}
            onPress={() => router.push(`/groups/${groupId}/${item.path}`)}
            className={
              index < links.length - 1
                ? 'min-h-[44px] flex-row items-center gap-3 border-b border-border px-4 py-4'
                : 'min-h-[44px] flex-row items-center gap-3 px-4 py-4'
            }
          >
            <View className='size-10 items-center justify-center rounded-card bg-muted'>
              <Ionicons name={item.icon} size={20} color={iconColor} />
            </View>
            <View className='flex-1'>
              <Text className='text-base font-semibold'>{item.label}</Text>
              <Text className='mt-0.5 text-sm text-muted-foreground'>
                {item.description}
              </Text>
            </View>
            <Ionicons name='chevron-forward' size={18} color={iconColor} />
          </Pressable>
        ))}
      </View>
    </DetailScreenTemplate>
  );
}

function SettingsState({ loading }: { loading: boolean }) {
  return loading ? (
    <Text
      className='mt-4 text-muted-foreground'
      accessibilityLiveRegion='polite'
    >
      Loading Group settings…
    </Text>
  ) : (
    <EmptyState icon='lock-closed-outline' title='Settings unavailable' />
  );
}

function GroupSettingsSection({
  title,
  canOpen,
  children,
}: {
  title: string;
  canOpen: (group: Group) => boolean;
  children: (group: Group) => ReactNode;
}) {
  const group = useGroup(useGroupId());
  return (
    <DetailScreenTemplate title={title} keyboardShouldPersistTaps='handled'>
      {group && canOpen(group) ? (
        <View className='gap-4 pt-4'>{children(group)}</View>
      ) : (
        <SettingsState loading={group === undefined} />
      )}
    </DetailScreenTemplate>
  );
}

export function GroupMembershipSettingsScreen() {
  const groupId = useGroupId();
  return (
    <GroupSettingsSection title='Your membership' canOpen={() => true}>
      {group => (
        <>
          <Button
            variant='outline'
            onPress={() => router.push(`/groups/${groupId}/questionnaire`)}
          >
            My questionnaire
          </Button>
          <Button
            variant='outline'
            onPress={() => router.push(`/groups/${groupId}/apply`)}
          >
            My application history
          </Button>
          {group.viewerRole !== 'OWNER' ? (
            <GroupOwnershipTransfer groupId={groupId} />
          ) : null}
          <GroupDiscordConnect groupId={groupId} />
          <GroupLeaveControl groupId={groupId} canLeave={group.canLeave} />
        </>
      )}
    </GroupSettingsSection>
  );
}

export function GroupAddonsSettingsScreen() {
  const groupId = useGroupId();
  return (
    <GroupSettingsSection
      title='Add-ons'
      canOpen={group => group.canManageMembers}
    >
      {() => (
        <>
          <Text accessibilityRole='header' className='text-lg font-semibold'>
            Discord
          </Text>
          <GroupDiscordSettings groupId={groupId} />
          <Text accessibilityRole='header' className='text-lg font-semibold'>
            Content settings
          </Text>
          {(['forms', 'polls', 'lists'] as const).map(kind => (
            <Button
              key={kind}
              variant='outline'
              onPress={() => router.push(`/groups/${groupId}/${kind}`)}
            >
              {kind === 'forms'
                ? 'Forms'
                : kind === 'polls'
                  ? 'Polls'
                  : 'Lists'}
            </Button>
          ))}
        </>
      )}
    </GroupSettingsSection>
  );
}

export function GroupAdmissionsSettingsScreen() {
  const groupId = useGroupId();
  const group = useGroup(groupId);
  return (
    <GroupApplicationReviewScreen
      settings={
        group?.canManageRoles ? (
          <>
            <GroupApplicationSettings
              groupId={groupId}
              applicationsEnabled={group.applicationsEnabled}
              questions={group.applicationQuestions}
            />
            <GroupEventSharingPolicy
              groupId={groupId}
              policy={group.eventSharingPolicy}
            />
          </>
        ) : null
      }
    />
  );
}

export function GroupDetailsSettingsScreen() {
  const groupId = useGroupId();
  const update = useUpdateGroup();
  return (
    <GroupSettingsSection
      title='Details'
      canOpen={group => group.canManageIdentity}
    >
      {group => (
        <GroupForm
          key={groupId}
          initial={group}
          onCancel={() => router.back()}
          onSave={async identity => {
            await update({
              groupId,
              name: identity.name,
              description: identity.description || null,
              image: identity.image || null,
            });
            router.back();
          }}
        />
      )}
    </GroupSettingsSection>
  );
}

export function GroupOwnershipSettingsScreen() {
  const groupId = useGroupId();
  const deleteGroup = useDeleteGroup();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await deleteGroup({ groupId, acknowledgeDiscordHandback: true });
      router.replace(`/g/${groupId}`);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not delete Group. Try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <GroupSettingsSection
      title='Ownership & safety'
      canOpen={group => group.canManageMembers}
    >
      {group => (
        <>
          <Button
            variant='outline'
            onPress={() => router.push(`/groups/${groupId}/members`)}
          >
            Manage Group members
          </Button>
          <Button
            variant='outline'
            onPress={() => router.push(`/groups/${groupId}/bans`)}
          >
            Manage bans
          </Button>
          {group.canManageIdentity ? (
            <>
              <GroupOwnershipTransfer groupId={groupId} />
              <Button
                variant='destructive'
                disabled={busy}
                isLoading={busy}
                onPress={() =>
                  showConfirmDialog({
                    title: 'Delete Group?',
                    message: `Permanently retire ${group.name} and remove its Group data and audience grants? Independent events, invitations, memberships, and RSVPs remain. Discord roles and memberships return to Discord staff, and pending removals continue. This is permanent.`,
                    confirmLabel: 'Delete Group',
                    destructive: true,
                    onConfirm: () => void remove(),
                  })
                }
              >
                Delete Group
              </Button>
            </>
          ) : null}
          {error ? (
            <Text accessibilityRole='alert' className='text-destructive'>
              {error}
            </Text>
          ) : null}
        </>
      )}
    </GroupSettingsSection>
  );
}
