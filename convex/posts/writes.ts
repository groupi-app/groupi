import { recordFixtureContent } from '../e2e/ownership';

import { setRepliesDisabledForPerson } from './controls';
import { purgeReply } from '../replies/writes';
import { hasDiscussionText } from '../../packages/shared/src/utils/discussion-content';
import type { Id } from '../_generated/dataModel';
import { validateContent, validateTitle } from '../lib/discussionContent';
import {
  discussionParent,
  discussionPermissions,
  requireDiscussionParent,
  requireDiscussionRole,
} from '../lib/discussionAccess';
import { resolveEventPermissions } from '../auth';
import { type MutationCtx } from '../_generated/server';
import { ConvexError } from 'convex/values';
import {
  notifyDiscussionMembers,
  notifyPerson,
  notifyMentionedUsers,
} from '../lib/notifications';
import { Doc } from '../_generated/dataModel';
import {
  type AttachmentInput,
  createAttachmentsForParent,
  deleteAttachmentsForParent,
} from '../attachments/model';

export async function createPostForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  {
    eventId,
    groupId,
    title,
    content,
    repliesDisabled,
    attachments = [],
  }: {
    eventId?: Id<'events'>;
    groupId?: Id<'groups'>;
    title: string;
    content: string;
    repliesDisabled?: boolean;
    attachments?: AttachmentInput[];
  }
) {
  const person = { _id: personId };
  const parent = discussionParent({ eventId, groupId });
  const membership = await requireDiscussionParent(ctx, parent, personId);
  if (parent.eventId) {
    const event = await ctx.db.get(parent.eventId);
    const permission = resolveEventPermissions(event!).createPosts;
    await requireDiscussionRole(
      ctx,
      parent.eventId,
      personId,
      permission === 'EVERYONE' ? 'ATTENDEE' : permission
    );
  }

  // Validate input
  title = validateTitle(title);
  content = await validateContent(ctx, personId, parent, content, 3000);
  if (!hasDiscussionText(content) && !attachments.length)
    throw new ConvexError({
      code: 'VALIDATION_ERROR',
      message: 'Post content or attachment is required',
    });

  // Create the post
  // Note: Don't set editedAt on creation - only set it when editing
  // This prevents the "edited" indicator from showing on new posts
  const postId = await ctx.db.insert('posts', {
    title: title.trim(),
    content: content.trim(),
    authorId: person._id,
    repliesDisabled,
    ...parent,
    membershipId: membership?.membership?._id,
  });

  await recordFixtureContent(ctx, person._id, { postId });

  if (attachments.length > 0) {
    await createAttachmentsForParent(ctx, {
      attachments,
      postId,
      personId: person._id,
    });
  }

  // Get the created post with populated data
  const post = await ctx.db.get(postId);

  // Notify all event members about the new post
  await notifyDiscussionMembers(ctx, {
    ...parent,
    type: 'NEW_POST',
    authorId: person._id,
    postId,
  });

  // Notify mentioned users (separate from general post notification)
  await notifyMentionedUsers(ctx, {
    content,
    authorId: person._id,
    ...parent,
    postId,
  });

  return { postId, post };
}
export async function updatePostForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  {
    postId,
    title,
    content,
    repliesDisabled,
    expectedRepliesRevision,
    attachmentsToAdd = [],
    attachmentIdsToDelete = [],
  }: {
    postId: Id<'posts'>;
    title?: string;
    content?: string;
    repliesDisabled?: boolean;
    expectedRepliesRevision?: number;
    attachmentsToAdd?: AttachmentInput[];
    attachmentIdsToDelete?: Id<'attachments'>[];
  }
) {
  // Require authentication
  const person = { _id: personId };

  // Get the post
  const post = await ctx.db.get(postId);
  if (!post) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Post not found' });
  }

  // Check if user can edit this post
  // User can edit if they are the author OR have moderator/organizer role in the event
  const isAuthor = post.authorId === person._id;
  const hasModeratorRole = (await discussionPermissions(ctx, post, personId))
    .canManage;

  if (!isAuthor && !hasModeratorRole) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: "You don't have permission to edit this post",
    });
  }

  if (repliesDisabled !== undefined) {
    if (expectedRepliesRevision === undefined)
      throw new ConvexError({
        code: 'VALIDATION_ERROR',
        message: 'A reply settings revision is required.',
      });
    await setRepliesDisabledForPerson(ctx, personId, {
      postId,
      repliesDisabled,
      expectedRevision: expectedRepliesRevision,
    });
    if (
      title === undefined &&
      content === undefined &&
      !attachmentsToAdd.length &&
      !attachmentIdsToDelete.length
    )
      return { post: await ctx.db.get(postId) };
  }

  // Prepare update data
  const now = Date.now();
  const updateData: Partial<Doc<'posts'>> = {
    editedAt: now,
    updatedAt: now,
  };

  if (title !== undefined) {
    if (!title.trim()) {
      throw new ConvexError({
        code: 'VALIDATION_ERROR',
        message: 'Post title cannot be empty',
      });
    }
    updateData.title = validateTitle(title, post.title);
  }

  if (content !== undefined) {
    updateData.content = await validateContent(
      ctx,
      personId,
      post,
      content,
      3000,
      post.content
    );
  }

  await deleteAttachmentsForParent(ctx, {
    attachmentIds: attachmentIdsToDelete,
    postId,
    personId: person._id,
  });

  if (attachmentsToAdd.length > 0) {
    await createAttachmentsForParent(ctx, {
      attachments: attachmentsToAdd,
      postId,
      personId: person._id,
    });
  }

  const remainingAttachment = await ctx.db
    .query('attachments')
    .withIndex('by_post', q => q.eq('postId', postId))
    .first();
  if (
    !hasDiscussionText(updateData.content ?? post.content) &&
    !remainingAttachment
  )
    throw new ConvexError({
      code: 'VALIDATION_ERROR',
      message: 'Post content or an attachment is required',
    });

  // Update the post
  await ctx.db.patch(postId, updateData);

  // Get the updated post
  const updatedPost = await ctx.db.get(postId);

  // If someone other than the author edited, notify the author
  const humanAuthorId = ctx.db.normalizeId('persons', post.authorId);
  if (!isAuthor && humanAuthorId) {
    await notifyPerson(ctx, {
      personId: humanAuthorId,
      type: 'EVENT_EDITED', // Reusing EVENT_EDITED for post edits by moderators
      authorId: person._id,
      ...discussionParent(post),
      postId,
    });
  }

  return { post: updatedPost };
}
export async function deletePostForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  { postId }: { postId: Id<'posts'> }
) {
  // Require authentication
  const person = { _id: personId };

  // Get the post
  const post = await ctx.db.get(postId);
  if (!post) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Post not found' });
  }

  // Check if user can delete this post
  // User can delete if they are the author OR have moderator/organizer role in the event
  const isAuthor = post.authorId === person._id;
  const hasModeratorRole = (await discussionPermissions(ctx, post, personId))
    .canManage;

  if (!isAuthor && !hasModeratorRole) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: "You don't have permission to delete this post",
    });
  }

  await purgePost(ctx, postId);
  return { success: true };
}

/** Parent retirement shares the same attachment and notification cleanup. */
export async function purgePost(ctx: MutationCtx, postId: Id<'posts'>) {
  // Delete all replies and their attachments first
  const replies = await ctx.db
    .query('replies')
    .withIndex('by_post', q => q.eq('postId', postId))
    .collect();

  for (const reply of replies) await purgeReply(ctx, reply._id);

  // Delete post attachments and storage files
  const postAttachments = await ctx.db
    .query('attachments')
    .withIndex('by_post', q => q.eq('postId', postId))
    .collect();

  for (const attachment of postAttachments) {
    await ctx.storage.delete(attachment.storageId);
    await ctx.db.delete(attachment._id);
  }

  // Delete any notifications related to this post
  const notifications = await ctx.db
    .query('notifications')
    .withIndex('by_post', q => q.eq('postId', postId))
    .collect();

  for (const notification of notifications) {
    for await (const delivery of ctx.db
      .query('pushDeliveries')
      .withIndex('by_notification', q =>
        q.eq('notificationId', notification._id)
      ))
      await ctx.db.delete(delivery._id);
    await ctx.db.delete(notification._id);
  }
  for await (const mute of ctx.db
    .query('mutedPosts')
    .withIndex('by_post', q => q.eq('postId', postId)))
    await ctx.db.delete(mute._id);

  // Delete the post
  if (await ctx.db.get(postId)) await ctx.db.delete(postId);

  return { success: true };
}
