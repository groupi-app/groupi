import { Button } from '@/components/ui/button';
import { useState, useCallback } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/text';
import { SafeAreaView } from '@/components/ui/safe-area-view';
import { router } from 'expo-router';
import { useCSSVariable } from 'uniwind';
import type { Id } from 'convex/_generated/dataModel';
import { useQuery } from 'convex/react';
import { api } from 'convex/_generated/api';
import { canCreatePosts } from '@groupi/shared/utils';

import { BackButton } from '@/components/ui/back-button';
import { AttachmentButton } from '@/components/attachments/attachment-button';
import { AttachmentPreview } from '@/components/attachments/attachment-preview';
import { PostComposerKeyboardView } from '@/components/posts/post-composer-keyboard-view';
import { PostTitleInput } from '@/components/posts/post-title-input';
import { RichTextEditor } from '@/components/posts/rich-text-editor';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingState } from '@/components/molecules';
import { useCreatePost } from '@/hooks/use-posts';
import { useCreateGroupPost } from '@/hooks/use-group-posts';
import { useAttachments } from '@/hooks/use-file-upload';
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes';
import { toast } from '@groupi/shared/platform';
import { createAfterUploading } from '@groupi/shared/utils';

import { PostRepliesSwitch } from './post-replies-switch';
import { postMutationError } from './post-mutation-error';
import { hasRichTextContent as hasContent } from './html-content';

type PostParent =
  | { eventId: Id<'events'>; groupId?: never }
  | { groupId: Id<'groups'>; eventId?: never };
export function NewPostScreen({ eventId, groupId }: PostParent) {
  const eventHeader = useQuery(
    api.events.queries.getEventHeader,
    eventId ? { eventId } : 'skip'
  );
  const group = useQuery(
    api.groups.queries.getGroup,
    groupId ? { groupId } : 'skip'
  );
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [repliesDisabled, setRepliesDisabled] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const createPost = useCreatePost();
  const createGroupPost = useCreateGroupPost();

  const {
    pendingUploads,
    isUploading,
    addFile,
    removeFile,
    uploadAll,
    clearAll,
  } = useAttachments();

  const handleContentChange = useCallback((html: string) => {
    setContent(html);
  }, []);

  const isValid =
    title.trim().length > 0 &&
    (hasContent(content) || pendingUploads.length > 0);
  const canSubmit = isValid && !isSubmitting && !isUploading;
  const postIconColor = String(
    useCSSVariable('--color-primary-foreground') ?? 'transparent'
  );
  const disabledIconColor = String(
    useCSSVariable('--color-muted-foreground') ?? 'transparent'
  );
  const hasChanges =
    title.trim().length > 0 ||
    hasContent(content) ||
    pendingUploads.length > 0 ||
    repliesDisabled;
  const allowNextNavigation = useUnsavedChanges(hasChanges);
  const canCreatePost = groupId
    ? !!group && group.joiningQuestionnaire?.canAccessMemberContent !== false
    : canCreatePosts(
        eventHeader?.effectiveRole ?? eventHeader?.userMembership?.role,
        eventHeader?.permissions
      );

  async function handleSubmit() {
    if (!canSubmit || !canCreatePost) return;

    setIsSubmitting(true);
    try {
      await createAfterUploading({
        expectedUploadCount: pendingUploads.length,
        uploadAll,
        create: async attachments => {
          const data = {
            title: title.trim(),
            content: hasContent(content) ? content : '',
            ...(repliesDisabled ? { repliesDisabled: true } : {}),
            attachments: attachments.map(r => ({
              storageId: r.storageId as Id<'_storage'>,
              filename: r.filename,
              size: r.size,
              mimeType: r.mimeType,
              width: r.width,
              height: r.height,
            })),
          };
          if (groupId) return createGroupPost({ ...data, groupId });
          if (eventId) return (await createPost({ ...data, eventId })).postId;
          throw new Error('A Post needs an Event or Group parent.');
        },
      });

      clearAll();
      toast.success('Post created!');
      allowNextNavigation();
      if (groupId) router.replace(`/groups/${groupId}/posts`);
      else router.back();
    } catch (error) {
      toast.error(
        postMutationError(
          error,
          error instanceof Error ? error.message : 'Failed to create post'
        )
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (groupId ? group === undefined : eventHeader === undefined) {
    return (
      <SafeAreaView className='flex-1 bg-background'>
        <View className='flex-row items-center border-b border-border px-4 py-3'>
          <BackButton />
          <Text className='ml-3 text-lg font-semibold text-foreground'>
            New Post
          </Text>
        </View>
        <LoadingState message='Checking posting permissions...' />
      </SafeAreaView>
    );
  }

  if (!canCreatePost) {
    return (
      <SafeAreaView className='flex-1 bg-background'>
        <View className='flex-row items-center border-b border-border px-4 py-3'>
          <BackButton />
          <Text className='ml-3 text-lg font-semibold text-foreground'>
            New Post
          </Text>
        </View>
        <EmptyState
          icon='lock-closed-outline'
          title='Posting unavailable'
          description={
            groupId
              ? 'Current Group membership and completed required onboarding are needed to post.'
              : "You don't have permission to create posts for this event."
          }
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className='flex-1 bg-background'>
      {/* Header */}
      <View className='flex-row items-center justify-between border-b border-border px-4 py-3'>
        <BackButton />
        <Text className='text-lg font-semibold text-foreground'>New Post</Text>
        <Button
          onPress={handleSubmit}
          disabled={!canSubmit}
          accessibilityRole='button'
          accessibilityLabel='Post'
          accessibilityState={{
            disabled: !canSubmit,
            busy: isSubmitting || isUploading,
          }}
          className={`flex-row items-center gap-1.5 rounded-button px-4 py-2 ${canSubmit ? 'bg-primary' : 'bg-muted'}`}
        >
          {!isUploading && !isSubmitting ? (
            <Ionicons
              name='paper-plane-outline'
              size={16}
              color={canSubmit ? postIconColor : disabledIconColor}
            />
          ) : null}
          <Text
            className={`text-sm font-semibold ${canSubmit ? 'text-primary-foreground' : 'text-muted-foreground'}`}
          >
            {isUploading
              ? 'Uploading...'
              : isSubmitting
                ? 'Posting...'
                : 'Post'}
          </Text>
        </Button>
      </View>

      <PostComposerKeyboardView>
        {/* Title input */}
        <View className='px-4 pt-4'>
          <PostTitleInput value={title} onChangeText={setTitle} />
        </View>

        {/* Rich text editor */}
        <View className='flex-1 px-4 pt-2'>
          <RichTextEditor
            placeholder="What's on your mind?"
            onChange={handleContentChange}
          />
        </View>

        {/* Attachment preview */}
        <PostRepliesSwitch
          repliesDisabled={repliesDisabled}
          disabled={isSubmitting || isUploading}
          onChange={setRepliesDisabled}
        />
        <AttachmentPreview uploads={pendingUploads} onRemove={removeFile} />

        {/* Attachment button */}
        <View className='flex-row items-center border-t border-border px-2 py-1'>
          <AttachmentButton
            onFilesSelected={files => {
              for (const file of files) {
                addFile(
                  file.uri,
                  file.filename,
                  file.mimeType,
                  file.width,
                  file.height,
                  file.size
                );
              }
            }}
            currentCount={pendingUploads.length}
            disabled={isSubmitting || isUploading}
            showLabel
          />
          {pendingUploads.length > 0 ? (
            <Text className='ml-2 text-sm text-muted-foreground'>
              {pendingUploads.length} file
              {pendingUploads.length === 1 ? '' : 's'} attached
            </Text>
          ) : null}
        </View>
      </PostComposerKeyboardView>
    </SafeAreaView>
  );
}
