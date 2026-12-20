import { Button } from '@/components/ui/button';
import { discussionLengthAllowed } from '@groupi/shared';
import { useState, useMemo, useEffect, useRef } from 'react';
import {
  View,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
} from 'react-native';
import { Text } from '@/components/ui/text';
import { SafeAreaView } from '@/components/ui/safe-area-view';
import { Ionicons } from '@expo/vector-icons';
import { useMutation } from 'convex/react';
import { api } from 'convex/_generated/api';
import { postMutationError } from './post-mutation-error';
import type { Id } from 'convex/_generated/dataModel';

import { useParentPostDetail } from '@/hooks/use-parent-post-detail';
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes';
import { useGlobalUser } from '@/context/global-user-context';
import {
  useDeletePost,
  useDeleteReply,
  useUpdateReply,
} from '@/hooks/use-posts';
import {
  usePostPresence,
  useTypingState,
  useTypingIndicators,
} from '@/hooks/use-presence';
import { useIsPostMuted, useTogglePostMute } from '@/hooks/use-muting';
import { useCreateReport } from '@/hooks/use-reports';
import { useAttachments } from '@/hooks/use-file-upload';
import { UserAvatar as Avatar } from '@/components/ui/user-avatar';
import { MemberAvatar } from '@/components/members/member-avatar';
import { BackButton } from '@/components/ui/back-button';
import {
  useActionMenu,
  type ActionMenuOption,
} from '@/components/ui/action-menu';
import { showConfirmDialog } from '@/components/ui/confirm-dialog';
import { AttachmentGallery } from '@/components/attachments/attachment-gallery';
import { AttachmentButton } from '@/components/attachments/attachment-button';
import { AttachmentEditList } from '@/components/attachments/attachment-edit-list';
import { AttachmentPreview } from '@/components/attachments/attachment-preview';
import { TypingIndicator } from '@/components/posts/typing-indicator';
import {
  MAX_REPLY_LENGTH,
  REPLY_EDITOR_HEIGHT,
  ReplyComposer,
} from '@/components/posts/reply-composer';
import {
  hasRichTextContent,
  HtmlContent,
  toRichTextHtml,
} from '@/components/posts/html-content';
import { RichTextEditor } from '@/components/posts/rich-text-editor';
import { EmptyState } from '@/components/ui/empty-state';
import { formatTimeAgo, LoadingState } from '@/components/molecules';
import { toast } from '@groupi/shared/platform';
import { createAfterUploading } from '@groupi/shared/utils';
import { router } from 'expo-router';

export function PostDetailScreen({
  postId,
  groupId,
}: {
  postId: Id<'posts'>;
  groupId?: Id<'groups'>;
}) {
  const { person } = useGlobalUser();
  const typedPostId = postId as Id<'posts'>;
  const postDetail = useParentPostDetail(typedPostId, groupId);
  const deletePost = useDeletePost();
  const setPinned = useMutation(api.posts.mutations.setPinned);
  const setRepliesDisabled = useMutation(
    api.posts.mutations.setRepliesDisabled
  );
  const controlPending = useRef({ pin: false, replies: false });
  const deleteReply = useDeleteReply();
  const updateReply = useUpdateReply();
  const postMuteState = useIsPostMuted(postId);
  const isPostMuted = postMuteState?.isMuted ?? false;
  const togglePostMute = useTogglePostMute();
  const createReport = useCreateReport();
  const { showActionMenu } = useActionMenu();

  // Presence & typing
  const { roomToken } = usePostPresence(postId);
  const { setTyping } = useTypingState(postId);
  const allTypingUsers = useTypingIndicators(roomToken ?? undefined);
  const currentPersonId = person?._id;
  const typingUsers = useMemo(
    () =>
      allTypingUsers.filter(
        (u: { personId: string }) => u.personId !== currentPersonId
      ),
    [allTypingUsers, currentPersonId]
  );

  const repliesDisabled = postDetail?.post.repliesDisabled ?? false;
  useEffect(() => {
    if (repliesDisabled) setTyping(false);
  }, [repliesDisabled, setTyping]);

  // Clear typing on unmount
  useEffect(() => {
    return () => setTyping(false);
  }, [setTyping]);

  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [editingReplyText, setEditingReplyText] = useState('');
  const [
    editingReplyAttachmentIdsToDelete,
    setEditingReplyAttachmentIdsToDelete,
  ] = useState<Set<string>>(new Set());

  const {
    pendingUploads: editingReplyUploads,
    isUploading: isUploadingReplyEdit,
    addFile: addReplyEditFile,
    removeFile: removeReplyEditFile,
    uploadAll: uploadReplyEditFiles,
    clearAll: clearReplyEditFiles,
  } = useAttachments();

  const allowNextNavigation = useUnsavedChanges(
    !!editingReplyId &&
      (hasRichTextContent(editingReplyText) ||
        editingReplyUploads.length > 0 ||
        editingReplyAttachmentIdsToDelete.size > 0)
  );

  if (postDetail === undefined) {
    return (
      <SafeAreaView className='flex-1 bg-background'>
        <View className='flex-row items-center px-4 py-3'>
          <BackButton />
          <Text className='text-lg font-semibold text-foreground'>Post</Text>
        </View>
        <LoadingState />
      </SafeAreaView>
    );
  }

  if (!postDetail?.post) {
    return (
      <SafeAreaView className='flex-1 bg-background'>
        <View className='flex-row items-center px-4 py-3'>
          <BackButton />
          <Text className='text-lg font-semibold text-foreground'>Post</Text>
        </View>
        <EmptyState
          icon='chatbubble-ellipses-outline'
          title='Post not found'
          description='This post may have been deleted or is no longer available.'
        />
      </SafeAreaView>
    );
  }

  const post = postDetail.post;
  const replies = post.replies ?? [];
  const postAttachments = post.attachments ?? [];
  const authorName =
    post?.author?.user?.name ?? post?.author?.person?.user?.name ?? 'Unknown';
  const authorImage =
    post?.author?.user?.image ?? post?.author?.person?.user?.image ?? undefined;
  const authorPersonId =
    post?.author?.kind === 'integration'
      ? undefined
      : post?.author?.person?._id;
  const isAuthor = person?._id && post?.author?.person?._id === person._id;
  const canModerate = postDetail.canModerate;
  const hasEditingReplyText = hasRichTextContent(editingReplyText);
  const isEditingReplyTooLong = !discussionLengthAllowed(
    editingReplyText,
    MAX_REPLY_LENGTH,
    replies.find(
      (reply: { _id: string; text: string }) => reply._id === editingReplyId
    )?.text
  );

  const editingReply = replies.find(reply => reply._id === editingReplyId);
  const remainingEditingReplyAttachments =
    (editingReply?.attachments?.length ?? 0) -
    editingReplyAttachmentIdsToDelete.size +
    editingReplyUploads.length;
  const canSaveEditedReply =
    hasEditingReplyText || remainingEditingReplyAttachments > 0;

  async function changePostControl(
    control: keyof typeof controlPending.current,
    change: () => Promise<unknown>,
    fallback: string
  ) {
    if (controlPending.current[control]) return;
    controlPending.current[control] = true;
    try {
      await change();
    } catch (error) {
      toast.error(postMutationError(error, fallback));
    } finally {
      controlPending.current[control] = false;
    }
  }

  function handlePostActions() {
    const options: ActionMenuOption[] = [];

    if (postDetail?.canEdit) {
      options.push({
        label: 'Edit Post',
        icon: 'create-outline',
        showChevron: true,
        onPress: () => {
          router.push(
            groupId
              ? `/groups/${groupId}/posts/${postId}/edit`
              : `/event/${post.eventId}/post/${postId}/edit`
          );
        },
      });
    }

    if (post.canPin) {
      const pinned = post.pinnedAt !== undefined;
      options.push({
        label: pinned ? 'Unpin' : 'Pin',
        icon: pinned ? 'remove-circle-outline' : 'pin-outline',
        onPress: () =>
          changePostControl(
            'pin',
            () =>
              setPinned({
                postId,
                pinned: !pinned,
                expectedRevision: post.pinRevision,
              }),
            'Could not update pin. Try again.'
          ),
      });
    }

    if (post.canSetRepliesDisabled) {
      options.push({
        label: repliesDisabled ? 'Reopen replies' : 'Close replies',
        icon: repliesDisabled ? 'lock-open-outline' : 'lock-closed-outline',
        onPress: () =>
          changePostControl(
            'replies',
            () =>
              setRepliesDisabled({
                postId,
                repliesDisabled: !repliesDisabled,
                expectedRevision: post.repliesRevision,
              }),
            'Could not change replies. Try again.'
          ),
      });
    }

    if (isAuthor || canModerate) {
      options.push({
        label: 'Delete Post',
        icon: 'trash-outline',
        destructive: true,
        onPress: () => {
          showConfirmDialog({
            title: 'Delete Post',
            message: 'This will also delete all replies. Are you sure?',
            confirmLabel: 'Delete',
            destructive: true,
            onConfirm: async () => {
              try {
                await deletePost({ postId: typedPostId });
                toast.success('Post deleted');
                allowNextNavigation();
                router.back();
              } catch {
                toast.error('Failed to delete post');
              }
            },
          });
        },
      });
    }

    // Always available actions
    options.push({
      label: isPostMuted ? 'Unmute Post' : 'Mute Post',
      icon: isPostMuted ? 'notifications-outline' : 'notifications-off-outline',
      onPress: () => togglePostMute(postId),
    });

    if (!isAuthor) {
      options.push({
        label: 'Report Post',
        icon: 'flag-outline',
        onPress: () =>
          createReport({
            targetType: 'POST',
            targetId: postId,
            reason: 'INAPPROPRIATE_CONTENT',
          }),
      });
    }

    showActionMenu({ title: 'Post Options', options });
  }

  async function handleSaveEditReply() {
    if (!editingReplyId) return;
    const editingReply = replies.find(
      (reply: { _id: string }) => reply._id === editingReplyId
    );
    const remainingAttachmentCount =
      (editingReply?.attachments?.length ?? 0) -
      editingReplyAttachmentIdsToDelete.size +
      editingReplyUploads.length;
    if (
      (!hasEditingReplyText && remainingAttachmentCount <= 0) ||
      isEditingReplyTooLong
    ) {
      if (isEditingReplyTooLong) {
        toast.error('Replies must be 5000 characters or less');
      }
      return;
    }

    try {
      await createAfterUploading({
        expectedUploadCount: editingReplyUploads.length,
        uploadAll: uploadReplyEditFiles,
        create: attachments =>
          updateReply({
            replyId: editingReplyId as Id<'replies'>,
            text: hasEditingReplyText ? editingReplyText.trim() : '',
            attachmentsToAdd: attachments.map(result => ({
              storageId: result.storageId as Id<'_storage'>,
              filename: result.filename,
              size: result.size,
              mimeType: result.mimeType,
              width: result.width,
              height: result.height,
            })),
            attachmentIdsToDelete: [
              ...editingReplyAttachmentIdsToDelete,
            ] as Id<'attachments'>[],
          }),
      });
      clearReplyEditFiles();
      setEditingReplyAttachmentIdsToDelete(new Set());
      setEditingReplyId(null);
      setEditingReplyText('');
      toast.success('Reply updated');
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to update reply'
      );
    }
  }

  function handleReplyActions(
    replyId: string,
    isReplyAuthor: boolean,
    replyContent: string
  ) {
    const options: ActionMenuOption[] = [];

    if (isReplyAuthor) {
      options.push({
        label: 'Edit Reply',
        icon: 'create-outline',
        onPress: () => {
          setTyping(false);
          setEditingReplyId(replyId);
          setEditingReplyText(toRichTextHtml(replyContent));
          setEditingReplyAttachmentIdsToDelete(new Set());
          clearReplyEditFiles();
        },
      });
    }

    if (isReplyAuthor || canModerate) {
      options.push({
        label: 'Delete Reply',
        icon: 'trash-outline',
        destructive: true,
        onPress: () => {
          showConfirmDialog({
            title: 'Delete Reply',
            message: 'Are you sure?',
            confirmLabel: 'Delete',
            destructive: true,
            onConfirm: async () => {
              try {
                await deleteReply({ replyId: replyId as Id<'replies'> });
                toast.success('Reply deleted');
              } catch {
                toast.error('Failed to delete reply');
              }
            },
          });
        },
      });
    }

    if (!isReplyAuthor) {
      options.push({
        label: 'Report Reply',
        icon: 'flag-outline',
        onPress: () =>
          createReport({
            targetType: 'REPLY',
            targetId: replyId,
            reason: 'INAPPROPRIATE_CONTENT',
          }),
      });
    }

    if (options.length > 0) {
      showActionMenu({ title: 'Reply Options', options });
    }
  }

  return (
    <SafeAreaView className='flex-1 bg-background'>
      <KeyboardAvoidingView
        className='flex-1'
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
      >
        {/* Header */}
        <View className='flex-row items-center justify-between border-b border-border px-4 py-3'>
          <View className='flex-row items-center'>
            <BackButton />
            <Text className='text-lg font-semibold text-foreground'>Post</Text>
          </View>
          {post ? (
            <Pressable
              accessibilityRole='button'
              accessibilityLabel='Post options'
              onPress={handlePostActions}
              className='p-2'
            >
              <Ionicons name='ellipsis-horizontal' size={20} color='#6b7280' />
            </Pressable>
          ) : null}
        </View>

        {/* Content */}
        <FlatList<(typeof replies)[number]>
          data={replies}
          keyExtractor={(item: { _id: string }) => item._id}
          ListHeaderComponent={
            <View className='border-b border-border px-4 pb-4 pt-4'>
              {/* Author */}
              <View className='flex-row items-center gap-2'>
                {authorPersonId ? (
                  <MemberAvatar
                    personId={authorPersonId as Id<'persons'>}
                    src={authorImage}
                    name={authorName}
                    size='md'
                  />
                ) : (
                  <Avatar src={authorImage} name={authorName} size='md' />
                )}
                <View>
                  <Text className='text-base font-medium text-foreground'>
                    {authorName}
                    {post?.author?.kind === 'integration'
                      ? ' · Integration'
                      : ''}
                  </Text>
                  <Text className='text-xs text-muted-foreground'>
                    {formatTimeAgo(post._creationTime)}
                  </Text>
                </View>
              </View>

              {/* Post content */}
              <View className='mt-3 flex-row items-center gap-2'>
                <Text className='min-w-0 shrink text-xl font-bold text-foreground'>
                  {post.title}
                </Text>
                {post.updatedAt && post.updatedAt !== post._creationTime ? (
                  <Text className='shrink-0 text-xs text-muted-foreground'>
                    (edited)
                  </Text>
                ) : null}
              </View>
              <HtmlContent html={post.content} className='mt-2' />

              {/* Post attachments */}
              {postAttachments.length > 0 ? (
                <AttachmentGallery attachments={postAttachments} />
              ) : null}

              {/* Reply count */}
              <View className='mt-4 flex-row items-center gap-1'>
                <Ionicons name='chatbubble-outline' size={16} color='#9ca3af' />
                <Text className='text-sm text-muted-foreground'>
                  {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
                </Text>
              </View>
            </View>
          }
          renderItem={({ item }) => {
            const replyAuthorName =
              item.author?.user?.name ??
              item.author?.person?.user?.name ??
              'Unknown';
            const replyAuthorImage =
              item.author?.user?.image ??
              item.author?.person?.user?.image ??
              undefined;
            const replyAuthorPersonId =
              item.author?.kind === 'integration'
                ? undefined
                : item.author?.person?._id;
            const isReplyAuthor =
              person?._id && item.author?.person?._id === person._id;
            const replyAttachments = item.attachments ?? [];

            const isEditing = editingReplyId === item._id;
            const replyContent = item.text ?? '';

            return (
              <Pressable
                onLongPress={() =>
                  handleReplyActions(item._id, !!isReplyAuthor, replyContent)
                }
                className='border-b border-border px-4 py-3'
              >
                <View className='flex-row items-start gap-2'>
                  {replyAuthorPersonId ? (
                    <MemberAvatar
                      personId={replyAuthorPersonId as Id<'persons'>}
                      src={replyAuthorImage}
                      name={replyAuthorName}
                      size='sm'
                    />
                  ) : (
                    <Avatar
                      src={replyAuthorImage}
                      name={replyAuthorName}
                      size='sm'
                    />
                  )}
                  <View className='flex-1'>
                    <View className='flex-row items-center gap-2'>
                      <Text className='text-sm font-medium text-foreground'>
                        {replyAuthorName}
                        {item.author?.kind === 'integration'
                          ? ' · Integration'
                          : ''}
                      </Text>
                      <Text className='text-xs text-muted-foreground'>
                        {formatTimeAgo(item._creationTime)}
                      </Text>
                    </View>
                    {isEditing ? (
                      <View className='mt-1'>
                        <RichTextEditor
                          key={item._id}
                          initialContent={editingReplyText}
                          placeholder='Edit your reply...'
                          onChange={setEditingReplyText}
                          variant='compact'
                          minHeight={REPLY_EDITOR_HEIGHT}
                          autofocus
                          accessibilityLabel='Edit reply'
                        />
                        {isEditingReplyTooLong ? (
                          <Text className='mt-1 text-xs text-error'>
                            Reply must be 5000 characters or less
                          </Text>
                        ) : null}
                        <AttachmentEditList
                          attachments={replyAttachments.filter(
                            (attachment: { _id: string }) =>
                              !editingReplyAttachmentIdsToDelete.has(
                                attachment._id
                              )
                          )}
                          onRemove={attachmentId =>
                            setEditingReplyAttachmentIdsToDelete(previous =>
                              new Set(previous).add(attachmentId)
                            )
                          }
                        />
                        <AttachmentPreview
                          uploads={editingReplyUploads}
                          onRemove={removeReplyEditFile}
                        />
                        <AttachmentButton
                          onFilesSelected={files => {
                            for (const file of files) {
                              addReplyEditFile(
                                file.uri,
                                file.filename,
                                file.mimeType,
                                file.width,
                                file.height,
                                file.size
                              );
                            }
                          }}
                          currentCount={
                            replyAttachments.length -
                            editingReplyAttachmentIdsToDelete.size +
                            editingReplyUploads.length
                          }
                          disabled={isUploadingReplyEdit}
                          showLabel
                        />
                        <View className='mt-2 flex-row gap-2'>
                          <Button
                            onPress={handleSaveEditReply}
                            disabled={
                              isUploadingReplyEdit ||
                              isEditingReplyTooLong ||
                              !canSaveEditedReply
                            }
                            className={`rounded-button px-3 py-1.5 ${
                              isUploadingReplyEdit ||
                              isEditingReplyTooLong ||
                              !canSaveEditedReply
                                ? 'bg-muted'
                                : 'bg-primary'
                            }`}
                          >
                            <Text
                              className={`text-xs font-medium ${
                                isUploadingReplyEdit ||
                                isEditingReplyTooLong ||
                                !canSaveEditedReply
                                  ? 'text-muted-foreground'
                                  : 'text-primary-foreground'
                              }`}
                            >
                              Save
                            </Text>
                          </Button>
                          <Pressable
                            onPress={() => {
                              setEditingReplyId(null);
                              setEditingReplyText('');
                              setEditingReplyAttachmentIdsToDelete(new Set());
                              clearReplyEditFiles();
                            }}
                            className='rounded-button border border-border px-3 py-1.5'
                          >
                            <Text className='text-xs font-medium text-muted-foreground'>
                              Cancel
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : replyContent ? (
                      <HtmlContent html={replyContent} className='mt-1' />
                    ) : null}
                    {!isEditing && replyAttachments.length > 0 ? (
                      <AttachmentGallery attachments={replyAttachments} />
                    ) : null}
                  </View>
                </View>
              </Pressable>
            );
          }}
          ListFooterComponent={
            postDetail.canLoadMoreReplies ? (
              <Button onPress={postDetail.loadMoreReplies}>
                Load more replies
              </Button>
            ) : null
          }
          contentContainerClassName='pb-4'
        />

        {/* Typing indicator */}
        <TypingIndicator typingUsers={repliesDisabled ? [] : typingUsers} />

        {!editingReplyId ? (
          <ReplyComposer
            postId={typedPostId}
            onTypingChange={setTyping}
            disabled={repliesDisabled}
          />
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
