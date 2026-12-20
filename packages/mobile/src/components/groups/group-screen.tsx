import {
  ActivityIndicator,
  Alert,
  ScrollView,
  Share,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useCSSVariable } from 'uniwind';
import type { Id } from 'convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { DetailScreenTemplate } from '@/components/templates/detail-screen-template';
import { Text } from '@/components/ui/text';
import { SafeAreaView } from '@/components/ui/safe-area-view';
import { SectionHeader } from '@/components/ui/section-header';
import { UserAvatar } from '@/components/ui/user-avatar';
import {
  useActionMenu,
  type ActionMenuOption,
} from '@/components/ui/action-menu';
import { useGroup, useGroupLanding } from '@/hooks/use-groups';
import {
  useGroupApplicationForm,
  useGroupApplications,
  useMyGroupApplications,
} from '@/hooks/use-group-applications';
import {
  useGroupMembers,
  useMyGroupInviteForGroup,
} from '@/hooks/use-group-invitations';
import { useJoiningQuestionnaireAccess } from '@/hooks/use-group-questionnaire';
import { useGlobalUser } from '@/context/global-user-context';
import { getPublicGroupUrl } from '@/lib/public-urls';
import { GroupDiscordRetiredStatus } from './group-discord-settings';
import { GroupContentFeed } from './group-content-feed';
import { GroupSharedEvents } from './group-shared-events-screen';
import { GroupInvitationCard } from './group-invitation-card';
import { GroupApplicationBoundary } from './group-application-screen';

type Group = NonNullable<ReturnType<typeof useGroup>>;

export function GroupDetailScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const id = groupId as Id<'groups'>;
  const group = useGroup(id);

  if (!group)
    return (
      <DetailScreenTemplate>
        <View className='gap-3 pt-6'>
          {group === undefined ? (
            <ActivityIndicator accessibilityLabel='Loading Group' />
          ) : (
            <>
              <GroupUnavailable />
              <GroupDiscordRetiredStatus groupId={id} />
            </>
          )}
        </View>
      </DetailScreenTemplate>
    );

  return <GroupHome group={group} />;
}

function GroupHome({ group }: { group: Group }) {
  const { showActionMenu } = useActionMenu();
  const iconColor = String(useCSSVariable('--color-foreground') ?? '');
  const id = group._id;
  const basePath = `/groups/${id}` as const;
  const canAccessContent =
    group.joiningQuestionnaire?.canAccessMemberContent !== false;

  function showOptions() {
    const options: ActionMenuOption[] = [
      {
        label: 'Your membership',
        icon: 'person-outline',
        showChevron: true,
        onPress: () => router.push(`${basePath}/settings/membership`),
      },
      {
        label: 'Share Group link',
        icon: 'share-outline',
        onPress: async () => {
          try {
            await Share.share({ message: getPublicGroupUrl(id) });
          } catch {
            Alert.alert('Could not share Group link', 'Try again.');
          }
        },
      },
    ];
    if (
      group.canManageIdentity ||
      group.canManageMembers ||
      group.canManageInvitations
    ) {
      options.unshift({
        label: 'Group settings',
        icon: 'settings-outline',
        showChevron: true,
        onPress: () => router.push(`${basePath}/settings`),
      });
    }
    showActionMenu({ title: group.name, options });
  }

  const identity = (
    <View className='gap-4 px-4 pt-4'>
      <GroupIdentity group={group} role={group.viewerRole} />
      {!canAccessContent ? (
        <View className='items-start gap-2'>
          <Text className='text-muted-foreground'>
            Complete required onboarding to access this Group’s content.
          </Text>
          <Button
            accessibilityLabel='Finish onboarding'
            onPress={() => router.push(`${basePath}/questionnaire`)}
          >
            Finish onboarding
          </Button>
        </View>
      ) : null}
      {group.canManageMembers ? <ReviewApplications groupId={id} /> : null}
    </View>
  );

  return (
    <DetailScreenTemplate
      scrollable={!canAccessContent}
      headerRight={
        <Button
          size='icon'
          variant='ghost'
          accessibilityLabel='Group options'
          onPress={showOptions}
        >
          <Ionicons name='ellipsis-horizontal' size={22} color={iconColor} />
        </Button>
      }
    >
      {canAccessContent ? (
        <GroupContentFeed
          groupId={id}
          header={
            <View className='gap-4'>
              {identity}
              <GroupMembersPreview
                groupId={id}
                memberCount={group.memberCount}
              />
              <View className='px-4 pb-4'>
                <GroupSharedEvents
                  groupId={id}
                  groupName={group.name}
                  canCreate={group.canShareEvents}
                />
              </View>
            </View>
          }
        />
      ) : (
        identity
      )}
    </DetailScreenTemplate>
  );
}

function GroupIdentity({
  group,
  role,
}: {
  group: { name: string; image?: string | null; description?: string | null };
  role?: Group['viewerRole'];
}) {
  return (
    <View className='gap-3'>
      <View className='flex-row items-center gap-3'>
        <UserAvatar
          src={group.image ?? undefined}
          name={group.name}
          size='lg'
        />
        <View className='min-w-0 flex-1 gap-1'>
          <Text accessibilityRole='header' variant='h2'>
            {group.name}
          </Text>
          {role === 'OWNER' || role === 'MODERATOR' ? (
            <Text className='self-start rounded-badge bg-muted px-2 py-0.5 text-xs font-medium text-sunken-foreground'>
              {role === 'OWNER' ? 'Owner' : 'Moderator'}
            </Text>
          ) : null}
        </View>
      </View>
      {group.description ? <Text>{group.description}</Text> : null}
    </View>
  );
}

function GroupUnavailable() {
  return (
    <View className='items-start gap-3'>
      <Text accessibilityRole='alert'>Group unavailable.</Text>
      <Button variant='outline' onPress={() => router.push('/groups')}>
        Your groups
      </Button>
    </View>
  );
}

function GroupMembersPreview({
  groupId,
  memberCount,
}: {
  groupId: Id<'groups'>;
  memberCount: number;
}) {
  const members = useGroupMembers(groupId, { numItems: 10, cursor: null });
  return (
    <View>
      <SectionHeader
        title='Members'
        count={memberCount}
        actionLabel='View all members'
        onAction={() => router.push(`/groups/${groupId}/members`)}
      />
      {members === undefined ? (
        <ActivityIndicator accessibilityLabel='Loading members' />
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className='px-4'
          contentContainerClassName='items-center gap-3 py-2'
        >
          {members.page.map(member => (
            <UserAvatar
              key={member.personId}
              name={member.name ?? member.username ?? 'Group member'}
              src={member.image ?? undefined}
              size='lg'
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function ReviewApplications({ groupId }: { groupId: Id<'groups'> }) {
  const pending = useGroupApplications({
    groupId,
    paginationOpts: { cursor: null, numItems: 1 },
    status: 'PENDING',
  });
  return pending?.page.length ? (
    <Button
      variant='outline'
      className='self-start'
      accessibilityLabel='Review applications'
      onPress={() => router.push(`/groups/${groupId}/settings/admissions`)}
    >
      Review applications
    </Button>
  ) : null;
}

export function GroupLandingScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const id = groupId as Id<'groups'>;
  const group = useGroupLanding(id);
  const { isAuthenticated, isLoading } = useGlobalUser();

  return (
    <SafeAreaView className='flex-1 bg-background'>
      <ScrollView contentContainerClassName='gap-4 p-6'>
        {group === undefined ? (
          <ActivityIndicator accessibilityLabel='Loading Group' />
        ) : !group ? (
          <>
            <GroupUnavailable />
            <GroupDiscordRetiredStatus groupId={id} />
          </>
        ) : (
          <>
            <GroupIdentity group={group} />
            {isLoading ? (
              <ActivityIndicator accessibilityLabel='Checking Group access' />
            ) : isAuthenticated ? (
              <GroupApplicationBoundary key={id} inline>
                <GroupAdmission groupId={id} />
              </GroupApplicationBoundary>
            ) : (
              <Button
                className='self-start'
                accessibilityLabel='Sign in or sign up'
                onPress={() =>
                  router.push({
                    pathname: '/(auth)/sign-in',
                    params: { returnTo: `/g/${id}` },
                  })
                }
              >
                Sign in or sign up
              </Button>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function GroupAdmission({ groupId }: { groupId: Id<'groups'> }) {
  const group = useGroup(groupId);
  const invitation = useMyGroupInviteForGroup(groupId);
  const form = useGroupApplicationForm({ groupId });
  const applicationHistory = useMyGroupApplications({
    groupId,
    paginationOpts: { cursor: null, numItems: 1 },
  });
  const questionnaire = useJoiningQuestionnaireAccess({ groupId });
  const basePath = `/groups/${groupId}` as const;

  if (group === undefined || invitation === undefined || form === undefined)
    return <ActivityIndicator accessibilityLabel='Checking Group access' />;

  const actionable = invitation?.status === 'PENDING' && invitation.available;
  const finishOnboarding = group?.joiningQuestionnaire?.requiresCompletion;

  function openApplication() {
    router.push(`${basePath}/apply`);
  }

  return (
    <View className='items-start gap-3'>
      {group ? (
        <Button
          onPress={() =>
            router.push(
              finishOnboarding ? `${basePath}/questionnaire` : basePath
            )
          }
        >
          {finishOnboarding ? 'Finish onboarding' : 'Open Group'}
        </Button>
      ) : actionable ? (
        <View className='w-full'>
          <GroupInvitationCard invite={invitation} />
        </View>
      ) : form.pending ? null : form.canApply ? (
        <Button accessibilityLabel='Apply to join' onPress={openApplication}>
          Apply to join
        </Button>
      ) : invitation ? null : (
        <Text className='text-muted-foreground'>
          {form.applicationsEnabled
            ? 'Applications are unavailable for your account right now.'
            : 'Membership is by invitation.'}
        </Text>
      )}
      {!group && invitation && !actionable ? (
        <View className='w-full'>
          <GroupInvitationCard invite={invitation} />
        </View>
      ) : null}
      {form.pending ? (
        <>
          <Text accessibilityLiveRegion='polite'>
            Application pending review
          </Text>
          <Button
            variant='outline'
            accessibilityLabel='Manage application'
            onPress={openApplication}
          >
            Manage application
          </Button>
        </>
      ) : applicationHistory?.page.length ? (
        <Button variant='link' onPress={openApplication}>
          Your application history
        </Button>
      ) : null}
      {!group && questionnaire?.canRead ? (
        <Button
          variant='link'
          accessibilityLabel='My retained questionnaire records'
          onPress={() => router.push(`${basePath}/questionnaire`)}
        >
          Your saved questionnaire records
        </Button>
      ) : null}
    </View>
  );
}
