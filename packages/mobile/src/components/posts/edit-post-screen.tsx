import { Button } from '@/components/ui/button';
import {
  useState,
  useEffect,
  useCallback,
  useLayoutEffect,
  useRef,
} from 'react';
import { View } from 'react-native';
import { Text } from '@/components/ui/text';
import { SafeAreaView } from '@/components/ui/safe-area-view';
import { router } from 'expo-router';
import type { Id } from 'convex/_generated/dataModel';

import { BackButton } from '@/components/ui/back-button';
import { LoadingState } from '@/components/molecules';
import { EmptyState } from '@/components/ui/empty-state';
import { PostComposerKeyboardView } from '@/components/posts/post-composer-keyboard-view';
import { PostTitleInput } from '@/components/posts/post-title-input';
import { RichTextEditor } from '@/components/posts/rich-text-editor';
import { AttachmentButton } from '@/components/attachments/attachment-button';
import {
  AttachmentEditList,
  type EditableAttachment,
} from '@/components/attachments/attachment-edit-list';
import { AttachmentPreview } from '@/components/attachments/attachment-preview';
import { useUpdatePost } from '@/hooks/use-posts';
import { useParentPostDetail } from '@/hooks/use-parent-post-detail';
import { useAttachments } from '@/hooks/use-file-upload';
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes';
import { toast } from '@groupi/shared/platform';
import { createAfterUploading } from '@groupi/shared/utils';

import { PostRepliesSwitch } from './post-replies-switch';
import { postMutationError } from './post-mutation-error';
import { hasRichTextContent as hasContent } from './html-content';

export function EditPostScreen({
  postId,
  groupId,
}: {
  postId: Id<'posts'>;
  groupId?: Id<'groups'>;
}) {
  const typedPostId = postId as Id<'posts'>;
  const postDetail = useParentPostDetail(typedPostId, groupId);
  const updatePost = useUpdatePost();

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [replySettings, setReplySettings] = useState<{
    repliesDisabled: boolean;
    expectedRepliesRevision: number;
  }>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [initialPost, setInitialPost] =
    useState<NonNullable<typeof postDetail>['post']>();
  const [attachmentIdsToDelete, setAttachmentIdsToDelete] = useState<
    Set<string>
  >(new Set());
  const {
    pendingUploads,
    isUploading,
    addFile,
    removeFile,
    uploadAll,
    clearAll,
  } = useAttachments();

  const post = postDetail?.post;
  const latestPost = useRef(post);
  useLayoutEffect(() => {
    latestPost.current = post;
  }, [post]);

  useEffect(() => {
    if (post && !initialPost) {
      setTitle(post.title ?? '');
      setContent(post.content ?? '');
      setInitialPost(post);
    }
  }, [post, initialPost]);

  const handleContentChange = useCallback((html: string) => {
    setContent(html);
  }, []);

  const titleChanged = title.trim() !== initialPost?.title;
  const contentChanged = content !== initialPost?.content;
  const hasChanges =
    initialPost !== undefined &&
    (titleChanged ||
      contentChanged ||
      replySettings !== undefined ||
      attachmentIdsToDelete.size > 0 ||
      pendingUploads.length > 0);

  const allowNextNavigation = useUnsavedChanges(hasChanges);

  if (postDetail === undefined) {
    return (
      <SafeAreaView className='flex-1 bg-background'>
        <View className='flex-row items-center px-4 py-3'>
          <BackButton />
          <Text className='text-lg font-semibold text-foreground'>
            Edit Post
          </Text>
        </View>
        <LoadingState />
      </SafeAreaView>
    );
  }

  if (!post) {
    return (
      <SafeAreaView className='flex-1 bg-background'>
        <View className='flex-row items-center px-4 py-3'>
          <BackButton />
          <Text className='text-lg font-semibold text-foreground'>
            Edit Post
          </Text>
        </View>
        <EmptyState
          icon='chatbubble-ellipses-outline'
          title='Post not found'
          description='This post may have been deleted or you may no longer have permission to edit it.'
        />
      </SafeAreaView>
    );
  }

  const canEdit = postDetail.canEdit;

  if (!canEdit) {
    return (
      <SafeAreaView className='flex-1 bg-background'>
        <View className='flex-row items-center px-4 py-3'>
          <BackButton />
          <Text className='text-lg font-semibold text-foreground'>
            Edit Post
          </Text>
        </View>
        <EmptyState
          icon='lock-closed-outline'
          title='Editing unavailable'
          description="You don't have permission to edit this post."
        />
      </SafeAreaView>
    );
  }

  const remainingAttachmentCount =
    (post.attachments?.length ?? 0) -
    attachmentIdsToDelete.size +
    pendingUploads.length;
  const replySettingsUnavailable =
    replySettings !== undefined && !post.canSetRepliesDisabled;
  const replySettingsStale =
    replySettings !== undefined &&
    replySettings.expectedRepliesRevision !== post.repliesRevision;
  const isValid =
    title.trim().length > 0 &&
    (hasContent(content) || remainingAttachmentCount > 0);

  const isSaveDisabled =
    !isValid ||
    !hasChanges ||
    replySettingsUnavailable ||
    replySettingsStale ||
    isSubmitting ||
    isUploading;

  async function handleSubmit() {
    if (
      !initialPost ||
      isSaveDisabled ||
      (replySettings !== undefined &&
        (!latestPost.current?.canSetRepliesDisabled ||
          replySettings.expectedRepliesRevision !==
            latestPost.current.repliesRevision))
    )
      return;

    setIsSubmitting(true);
    try {
      await createAfterUploading({
        expectedUploadCount: pendingUploads.length,
        uploadAll,
        create: attachments =>
          updatePost({
            postId: typedPostId,
            ...(titleChanged ? { title: title.trim() } : {}),
            ...(contentChanged
              ? { content: hasContent(content) ? content : '' }
              : {}),
            ...replySettings,
            attachmentsToAdd: attachments.map(result => ({
              storageId: result.storageId as Id<'_storage'>,
              filename: result.filename,
              size: result.size,
              mimeType: result.mimeType,
              width: result.width,
              height: result.height,
            })),
            attachmentIdsToDelete: [
              ...attachmentIdsToDelete,
            ] as Id<'attachments'>[],
          }),
      });
      clearAll();
      toast.success('Post updated!');
      allowNextNavigation();
      router.back();
    } catch (error) {
      toast.error(postMutationError(error, 'Failed to update post'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <SafeAreaView className='flex-1 bg-background'>
      {/* Header */}
      <View className='flex-row items-center justify-between border-b border-border px-4 py-3'>
        <BackButton />
        <Text className='text-lg font-semibold text-foreground'>Edit Post</Text>
        <Button
          onPress={handleSubmit}
          disabled={isSaveDisabled}
          className={`rounded-button px-4 py-2 ${!isSaveDisabled ? 'bg-primary' : 'bg-muted'}`}
        >
          <Text
            className={`text-sm font-semibold ${!isSaveDisabled ? 'text-primary-foreground' : 'text-muted-foreground'}`}
          >
            {isUploading ? 'Uploading...' : isSubmitting ? 'Saving...' : 'Save'}
          </Text>
        </Button>
      </View>

      <PostComposerKeyboardView>
        {/* Title input */}
        <View className='px-4 pt-4'>
          <PostTitleInput value={title} onChangeText={setTitle} />
        </View>

        {/* Rich text editor — only mount once we have initial content */}
        <View className='flex-1 px-4 pt-2'>
          {initialPost ? (
            <RichTextEditor
              initialContent={initialPost.content ?? ''}
              placeholder="What's on your mind?"
              onChange={handleContentChange}
            />
          ) : (
            <LoadingState message='Loading content...' />
          )}
        </View>

        <AttachmentEditList
          attachments={(post.attachments ?? []).filter(
            (attachment: EditableAttachment) =>
              !attachmentIdsToDelete.has(attachment._id)
          )}
          onRemove={attachmentId =>
            setAttachmentIdsToDelete(previous =>
              new Set(previous).add(attachmentId)
            )
          }
        />
        {initialPost && post.canSetRepliesDisabled ? (
          <PostRepliesSwitch
            repliesDisabled={
              replySettings?.repliesDisabled ?? post.repliesDisabled
            }
            disabled={isSubmitting || isUploading}
            onChange={repliesDisabled =>
              setReplySettings(
                repliesDisabled === post.repliesDisabled
                  ? undefined
                  : {
                      repliesDisabled,
                      expectedRepliesRevision:
                        replySettings?.expectedRepliesRevision ??
                        post.repliesRevision,
                    }
              )
            }
          />
        ) : null}
        {replySettingsUnavailable || replySettingsStale ? (
          <View className='gap-2 px-4 py-3'>
            <Text className='text-sm text-muted-foreground'>
              {replySettingsUnavailable
                ? 'Your permission to change replies was removed.'
                : 'Reply settings changed while you were editing.'}
            </Text>
            <Button
              variant='outline'
              accessibilityLabel='Use current reply setting'
              onPress={() => setReplySettings(undefined)}
              disabled={isSubmitting || isUploading}
            >
              <Text>Use current reply setting</Text>
            </Button>
          </View>
        ) : null}
        <AttachmentPreview uploads={pendingUploads} onRemove={removeFile} />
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
            currentCount={
              (post.attachments?.length ?? 0) -
              attachmentIdsToDelete.size +
              pendingUploads.length
            }
            disabled={isSubmitting || isUploading}
            showLabel
          />
        </View>
      </PostComposerKeyboardView>
    </SafeAreaView>
  );
}
