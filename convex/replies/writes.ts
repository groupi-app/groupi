import { createReplyArgs, updateReplyArgs, deleteReplyArgs } from './model';
import type { MutationCtx } from '../_generated/server';
import { ConvexError, type Infer } from 'convex/values';
import { hasEventRoleForPerson } from '../auth';
import {
  notifyThreadParticipants,
  notifyMentionedUsers,
} from '../lib/notifications';
import {
  createAttachmentsForParent,
  deleteAttachmentsForParent,
} from '../attachments/model';

import type { Id } from '../_generated/dataModel';

/** Shared createReply operation. The adapter supplies a verified actor. */
export async function createReplyForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  { postId, text, attachments = [] }: Infer<typeof createReplyArgs>
) {
  // Get the post
  const post = await ctx.db.get(postId);
  if (!post) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Post not found' });
  }

  // Verify user is a member of the event
  const membership = await ctx.db
    .query('memberships')
    .withIndex('by_person_event', q =>
      q.eq('personId', personId).eq('eventId', post.eventId)
    )
    .first();

  if (!membership) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'You must be a member of this event to reply',
    });
  }

  const normalizedText = text.trim();
  if (!normalizedText && attachments.length === 0) {
    throw new ConvexError({
      code: 'VALIDATION_ERROR',
      message: 'Reply text or an attachment is required',
    });
  }

  // Create the reply
  // Note: Don't set updatedAt on creation - only set it when editing
  // This prevents the "edited" indicator from showing on new replies
  const replyId = await ctx.db.insert('replies', {
    postId,
    text: normalizedText,
    authorId: personId,
    membershipId: membership._id,
  });

  if (attachments.length > 0) {
    await createAttachmentsForParent(ctx, {
      attachments,
      replyId,
      personId,
    });
  }

  // Notify post author and other reply participants
  await notifyThreadParticipants(ctx, {
    postId,
    eventId: post.eventId,
    postAuthorId: post.authorId,
    replyAuthorId: personId,
  });

  // Notify mentioned users (separate from thread participant notification)
  await notifyMentionedUsers(ctx, {
    content: normalizedText,
    authorId: personId,
    eventId: post.eventId,
    postId,
  });

  return { replyId };
}

/** Shared updateReply operation. The adapter supplies a verified actor. */
export async function updateReplyForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  {
    replyId,
    text,
    attachmentsToAdd = [],
    attachmentIdsToDelete = [],
  }: Infer<typeof updateReplyArgs>
) {
  // Get the reply
  const reply = await ctx.db.get(replyId);
  if (!reply) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Reply not found' });
  }

  // Get the post to check event permissions
  const post = await ctx.db.get(reply.postId);
  if (!post) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Post not found' });
  }

  // Check if user can edit this reply
  // User can edit if they are the author OR have moderator/organizer role
  const isAuthor = reply.authorId === personId;
  const hasModeratorRole = await hasEventRoleForPerson(
    ctx,
    post.eventId,
    personId,
    'MODERATOR'
  );

  if (!isAuthor && !hasModeratorRole) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: "You don't have permission to edit this reply",
    });
  }

  await deleteAttachmentsForParent(ctx, {
    attachmentIds: attachmentIdsToDelete,
    replyId,
    personId,
  });

  if (attachmentsToAdd.length > 0) {
    await createAttachmentsForParent(ctx, {
      attachments: attachmentsToAdd,
      replyId,
      personId,
    });
  }

  const remainingAttachment = await ctx.db
    .query('attachments')
    .withIndex('by_reply', q => q.eq('replyId', replyId))
    .first();
  if (!text.trim() && !remainingAttachment) {
    throw new ConvexError({
      code: 'VALIDATION_ERROR',
      message: 'Reply text or an attachment is required',
    });
  }

  // Update the reply with updatedAt timestamp
  await ctx.db.patch(replyId, { text: text.trim(), updatedAt: Date.now() });

  return { reply: await ctx.db.get(replyId) };
}

/** Shared deleteReply operation. The adapter supplies a verified actor. */
export async function deleteReplyForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  { replyId }: Infer<typeof deleteReplyArgs>
) {
  // Get the reply
  const reply = await ctx.db.get(replyId);
  if (!reply) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Reply not found' });
  }

  // Get the post to check event membership
  const post = await ctx.db.get(reply.postId);
  if (!post) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Post not found' });
  }

  // Check if user is author or moderator/organizer
  const membership = await ctx.db
    .query('memberships')
    .withIndex('by_person_event', q =>
      q.eq('personId', personId).eq('eventId', post.eventId)
    )
    .first();

  if (!membership) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'You are not a member of this event',
    });
  }

  const canDelete =
    reply.authorId === personId ||
    membership.role === 'ORGANIZER' ||
    membership.role === 'MODERATOR';

  if (!canDelete) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: "You don't have permission to delete this reply",
    });
  }

  // Delete reply attachments and storage files
  const attachments = await ctx.db
    .query('attachments')
    .withIndex('by_reply', q => q.eq('replyId', replyId))
    .collect();

  for (const attachment of attachments) {
    await ctx.storage.delete(attachment.storageId);
    await ctx.db.delete(attachment._id);
  }

  await ctx.db.delete(replyId);
  return { success: true };
}
