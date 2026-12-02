import { View, Pressable } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import type { Id } from 'convex/_generated/dataModel';
import { UserAvatar } from '@/components/ui/user-avatar';
import { MemberAvatar } from '@/components/members/member-avatar';
import { Timestamp } from '@/components/molecules';
import {
  useActionMenu,
  type ActionMenuOption,
} from '@/components/ui/action-menu';
import { showConfirmDialog } from '@/components/ui/confirm-dialog';
import { useDeletePost } from '@/hooks/use-posts';
import { useIsPostMuted, useTogglePostMute } from '@/hooks/use-muting';
import { useCreateReport } from '@/hooks/use-reports';
import { toast } from '@groupi/shared/platform';
import { ContentCardActions } from '@/components/content/content-card-actions';
import { cn } from '@/lib/utils';
import { htmlToPlainText } from './html-content';

export interface PostCardProps {
  post: {
    _id: string;
    title: string;
    content: string;
    _creationTime: number;
    updatedAt?: number;
    authorId?: string;
    author?: {
      kind?: 'user' | 'integration';
      name?: string | null;
      image?: string | null;
      person?: {
        _id: string;
        user?: { name: string | null; image?: string | null };
      };
      user?: { name: string | null; image?: string | null } | null;
    } | null;
    replyCount?: number;
    replyCountIsLowerBound?: boolean;
    unreadCount?: number;
    unreadCountIsLowerBound?: boolean;
    pinnedAt?: number;
    repliesDisabled?: boolean;
  };
  eventId?: string;
  groupId?: string;
  currentPersonId: string;
  userRole?: string;
  pinAction?: ActionMenuOption;
}

export function PostCard({
  post,
  eventId,
  groupId,
  currentPersonId,
  userRole,
  pinAction,
}: PostCardProps) {
  // Handle both author.user and author.person.user shapes
  const authorName =
    post.author?.name ??
    post.author?.user?.name ??
    post.author?.person?.user?.name ??
    'Unknown';
  const authorImage =
    post.author?.image ??
    post.author?.user?.image ??
    post.author?.person?.user?.image ??
    undefined;
  const replyCount = post.replyCount;
  const repliesLabel =
    replyCount === undefined
      ? undefined
      : `${replyCount}${post.replyCountIsLowerBound ? '+' : ''} ${replyCount === 1 ? 'reply' : 'replies'}`;
  const unreadLabel = post.unreadCount
    ? `${post.unreadCount}${post.unreadCountIsLowerBound ? '+' : ''} unread ${post.unreadCount === 1 ? 'notification' : 'notifications'}`
    : undefined;
  const isEdited =
    post.updatedAt !== undefined && post.updatedAt !== post._creationTime;
  const isAuthor = post.authorId === currentPersonId;
  const canModerate =
    userRole === 'ORGANIZER' ||
    userRole === 'MODERATOR' ||
    userRole === 'OWNER';
  const path = groupId
    ? `/groups/${groupId}/posts/${post._id}`
    : eventId
      ? `/event/${eventId}/post/${post._id}`
      : undefined;
  const mutedState = useIsPostMuted(post._id);
  const isMuted = mutedState?.isMuted ?? false;
  const togglePostMute = useTogglePostMute();
  const deletePost = useDeletePost();
  const createReport = useCreateReport();
  const { showActionMenu } = useActionMenu();

  // Preserve block boundaries so adjacent paragraphs do not become one long word.
  const plainContent = htmlToPlainText(post.content).trim();

  function handleLongPress() {
    const options: ActionMenuOption[] = [
      {
        label: isMuted ? 'Unmute Post' : 'Mute Post',
        icon: isMuted ? 'notifications-outline' : 'notifications-off-outline',
        onPress: () => togglePostMute(post._id),
      },
    ];
    if (pinAction) options.unshift(pinAction);

    if (isAuthor || (groupId && canModerate)) {
      options.push({
        label: 'Edit Post',
        icon: 'create-outline',
        showChevron: true,
        onPress: () => path && router.push(`${path}/edit`),
      });
    } else {
      options.push({
        label: 'Report Post',
        icon: 'flag-outline',
        onPress: () =>
          createReport({
            targetType: 'POST',
            targetId: post._id,
            reason: 'INAPPROPRIATE_CONTENT',
          }),
      });
    }

    if (isAuthor || canModerate) {
      options.push({
        label: 'Delete Post',
        icon: 'trash-outline',
        destructive: true,
        onPress: () =>
          showConfirmDialog({
            title: 'Delete Post',
            message: 'This will also delete all replies. Are you sure?',
            confirmLabel: 'Delete',
            destructive: true,
            onConfirm: async () => {
              try {
                await deletePost({ postId: post._id as Id<'posts'> });
                toast.success('Post deleted');
              } catch {
                toast.error('Failed to delete post');
              }
            },
          }),
      });
    }

    showActionMenu({ title: post.title, options });
  }

  const card = (
    <Pressable
      onPress={() => path && router.push(path)}
      onLongPress={handleLongPress}
      accessibilityRole='button'
      accessibilityLabel={`${post.pinnedAt === undefined ? '' : 'Pinned, '}${post.title}, by ${authorName}${post.repliesDisabled ? ', replies closed' : ''}${repliesLabel === undefined ? '' : `, ${repliesLabel}`}${unreadLabel ? `, ${unreadLabel}` : ''}`}
      accessibilityHint='Opens post and replies. Long press for post actions.'
    >
      <Card>
        {post.pinnedAt !== undefined ? (
          <Text className='mb-2 text-xs font-semibold text-muted-foreground'>
            Pinned
          </Text>
        ) : null}
        {/* Author row */}
        <View
          className={cn('flex-row items-center gap-2', pinAction && 'pr-12')}
        >
          {post.author?.kind === 'integration' || !post.authorId ? (
            <UserAvatar src={authorImage} name={authorName} size='sm' />
          ) : (
            <MemberAvatar
              personId={post.authorId as Id<'persons'>}
              src={authorImage}
              name={authorName}
              size='sm'
            />
          )}
          <View className='flex-1'>
            <Text variant='small'>
              {authorName}
              {post.author?.kind === 'integration' ? ' · Integration' : ''}
            </Text>
            <View className='flex-row items-center gap-1'>
              <Timestamp time={post._creationTime} className='text-xs' />
              {isEdited ? (
                <Text className='text-xs text-muted-foreground'>(edited)</Text>
              ) : null}
            </View>
          </View>
        </View>

        {/* Title */}
        <Text className='mt-2 text-base font-semibold' numberOfLines={2}>
          {post.title}
        </Text>

        {/* Content preview — always show plain text in card */}
        <Text variant='muted' className='mt-1 text-sm' numberOfLines={3}>
          {plainContent || post.content}
        </Text>

        {post.repliesDisabled ? (
          <Text className='mt-2 text-xs text-muted-foreground'>
            Replies closed
          </Text>
        ) : null}
        {/* Reply count */}
        {replyCount || unreadLabel ? (
          <View className='mt-3 flex-row flex-wrap items-center gap-1'>
            {replyCount ? (
              <>
                <Ionicons name='chatbubble-outline' size={14} color='#9ca3af' />
                <Text variant='muted' className='text-sm'>
                  {repliesLabel}
                </Text>
              </>
            ) : null}
            {unreadLabel ? (
              <Text className='ml-2 text-sm font-medium text-primary'>
                Unread
              </Text>
            ) : null}
          </View>
        ) : null}
      </Card>
    </Pressable>
  );
  return pinAction ? (
    <View className='relative'>
      {card}
      <ContentCardActions
        title={post.title}
        onPress={handleLongPress}
        className='absolute right-2 top-2'
      />
    </View>
  ) : (
    card
  );
}
