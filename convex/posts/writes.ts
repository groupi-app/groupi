import { createPostArgs, updatePostArgs, deletePostArgs } from './model';
import type { MutationCtx } from '../_generated/server';
import { ConvexError, type Infer } from 'convex/values';
import {
  hasEventRoleForPerson,
  requireEventPermissionForPerson,
} from '../auth';
import {
  notifyEventMembers,
  notifyPerson,
  notifyMentionedUsers,
} from '../lib/notifications';
import type { Doc, Id } from '../_generated/dataModel';
import {
  createAttachmentsForParent,
  deleteAttachmentsForParent,
} from '../attachments/model';

/** Shared createPost operation. The adapter supplies a verified actor. */
export async function createPostForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  { eventId, title, content, attachments = [] }: Infer<typeof createPostArgs>
) {
  const membership = await requireEventPermissionForPerson(
    ctx,
    eventId,
    personId,
    'createPosts'
  );

  // Validate input
  if (!title.trim()) {
    throw new ConvexError({
      code: 'VALIDATION_ERROR',
      message: 'Post title is required',
    });
  }
  if (!content.trim()) {
    throw new ConvexError({
      code: 'VALIDATION_ERROR',
      message: 'Post content is required',
    });
  }

  // Create the post
  // Note: Don't set editedAt on creation - only set it when editing
  // This prevents the "edited" indicator from showing on new posts
  const postId = await ctx.db.insert('posts', {
    title: title.trim(),
    content: content.trim(),
    authorId: personId,
    eventId,
    membershipId: membership._id,
  });

  if (attachments.length > 0) {
    await createAttachmentsForParent(ctx, {
      attachments,
      postId,
      personId,
    });
  }

  // Get the created post with populated data
  const post = await ctx.db.get(postId);

  // Notify all event members about the new post
  await notifyEventMembers(ctx, {
    eventId,
    type: 'NEW_POST',
    authorId: personId,
    postId,
  });

  // Notify mentioned users (separate from general post notification)
  await notifyMentionedUsers(ctx, {
    content,
    authorId: personId,
    eventId,
    postId,
  });

  return { postId, post };
}

/** Shared updatePost operation. The adapter supplies a verified actor. */
export async function updatePostForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  {
    postId,
    title,
    content,
    attachmentsToAdd = [],
    attachmentIdsToDelete = [],
  }: Infer<typeof updatePostArgs>
) {
  // Get the post
  const post = await ctx.db.get(postId);
  if (!post) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Post not found' });
  }

  // Check if user can edit this post
  // User can edit if they are the author OR have moderator/organizer role in the event
  const isAuthor = post.authorId === personId;
  const hasModeratorRole = await hasEventRoleForPerson(
    ctx,
    post.eventId,
    personId,
    'MODERATOR'
  );

  if (!isAuthor && !hasModeratorRole) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: "You don't have permission to edit this post",
    });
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
    updateData.title = title.trim();
  }

  if (content !== undefined) {
    if (!content.trim()) {
      throw new ConvexError({
        code: 'VALIDATION_ERROR',
        message: 'Post content cannot be empty',
      });
    }
    updateData.content = content.trim();
  }

  await deleteAttachmentsForParent(ctx, {
    attachmentIds: attachmentIdsToDelete,
    postId,
    personId,
  });

  if (attachmentsToAdd.length > 0) {
    await createAttachmentsForParent(ctx, {
      attachments: attachmentsToAdd,
      postId,
      personId,
    });
  }

  // Update the post
  await ctx.db.patch(postId, updateData);

  // Get the updated post
  const updatedPost = await ctx.db.get(postId);

  // If someone other than the author edited, notify the author
  if (!isAuthor && post.authorId) {
    await notifyPerson(ctx, {
      personId: post.authorId,
      type: 'EVENT_EDITED', // Reusing EVENT_EDITED for post edits by moderators
      authorId: personId,
      eventId: post.eventId,
      postId,
    });
  }

  return { post: updatedPost };
}

/** Shared deletePost operation. The adapter supplies a verified actor. */
export async function deletePostForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  { postId }: Infer<typeof deletePostArgs>
) {
  // Get the post
  const post = await ctx.db.get(postId);
  if (!post) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Post not found' });
  }

  // Check if user can delete this post
  // User can delete if they are the author OR have moderator/organizer role in the event
  const isAuthor = post.authorId === personId;
  const hasModeratorRole = await hasEventRoleForPerson(
    ctx,
    post.eventId,
    personId,
    'MODERATOR'
  );

  if (!isAuthor && !hasModeratorRole) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: "You don't have permission to delete this post",
    });
  }

  // Delete all replies and their attachments first
  const replies = await ctx.db
    .query('replies')
    .withIndex('by_post', q => q.eq('postId', postId))
    .collect();

  for (const reply of replies) {
    // Delete reply attachments and storage files
    const replyAttachments = await ctx.db
      .query('attachments')
      .withIndex('by_reply', q => q.eq('replyId', reply._id))
      .collect();

    for (const attachment of replyAttachments) {
      await ctx.storage.delete(attachment.storageId);
      await ctx.db.delete(attachment._id);
    }

    await ctx.db.delete(reply._id);
  }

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
    await ctx.db.delete(notification._id);
  }

  // Delete the post
  await ctx.db.delete(postId);

  return { success: true };
}
