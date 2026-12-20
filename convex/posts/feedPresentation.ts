import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { requireEventPost } from '../lib/discussionAccess';
import { controlFields, postControls } from './controls';
import { postDocument } from './model';
import { getDiscussionActorWithUser } from './presentation';

const pinnedUser = v.object({
  _id: v.string(),
  name: v.union(v.string(), v.null()),
  username: v.union(v.string(), v.null()),
  email: v.union(v.string(), v.null()),
  image: v.union(v.string(), v.null()),
});
export const eventFeedPost = v.object({
  ...postDocument.fields,
  eventId: v.id('events'),
  ...controlFields,
  author: v.union(
    v.object({
      kind: v.union(v.literal('user'), v.literal('integration')),
      user: pinnedUser,
      person: v.object({
        _id: v.union(v.id('persons'), v.id('authorizationPrincipals')),
        user: pinnedUser,
      }),
    }),
    v.null()
  ),
  replyCount: v.number(),
  recentReplyAuthors: v.array(
    v.object({
      id: v.string(),
      kind: v.union(v.literal('user'), v.literal('integration')),
      _creationTime: v.number(),
      user: v.object({
        name: v.union(v.string(), v.null()),
        email: v.string(),
        image: v.union(v.string(), v.null()),
      }),
    })
  ),
});
const FEED_REPLY_PREVIEW_LIMIT = 20;

function postReplies(ctx: QueryCtx, postId: Id<'posts'>) {
  return ctx.db
    .query('replies')
    .withIndex('by_post', q => q.eq('postId', postId))
    .order('desc');
}

export async function readFeedReplyPreview(ctx: QueryCtx, postId: Id<'posts'>) {
  const recent = await postReplies(ctx, postId).take(
    FEED_REPLY_PREVIEW_LIMIT + 1
  );
  const replies = recent.slice(0, FEED_REPLY_PREVIEW_LIMIT);
  return {
    replies,
    replyCount: replies.length,
    replyCountIsLowerBound: recent.length > FEED_REPLY_PREVIEW_LIMIT,
  };
}

async function presentEventPostWithReplies(
  ctx: QueryCtx,
  personId: Id<'persons'>,
  canManage: boolean,
  post: ReturnType<typeof requireEventPost<Doc<'posts'>>>,
  replies: Doc<'replies'>[]
) {
  const actor = await getDiscussionActorWithUser(ctx, post.authorId);
  const user = actor
    ? {
        _id: actor.user._id,
        name: actor.user.name ?? null,
        username: actor.user.username ?? null,
        email: actor.user.email ?? null,
        image: actor.user.image ?? null,
      }
    : null;
  const seen = new Set<string>();
  const recentReplyAuthors = [];
  for (const reply of replies) {
    if (seen.has(reply.authorId)) continue;
    seen.add(reply.authorId);
    const by = await getDiscussionActorWithUser(ctx, reply.authorId);
    if (by)
      recentReplyAuthors.push({
        id: String(reply.authorId),
        kind: by.kind,
        _creationTime: reply._creationTime,
        user: {
          name: by.user.name ?? null,
          email: by.user.email ?? '',
          image: by.user.image ?? null,
        },
      });
    if (recentReplyAuthors.length === 3) break;
  }
  return {
    ...post,
    ...postControls(post, personId, canManage),
    author:
      actor && user
        ? {
            kind: actor.kind,
            user,
            person: { _id: actor.person._id, user },
          }
        : null,
    replyCount: replies.length,
    recentReplyAuthors,
  };
}

export async function presentLegacyEventFeedPosts(
  ctx: QueryCtx,
  personId: Id<'persons'>,
  canManage: boolean,
  storedPosts: Doc<'posts'>[]
) {
  const postsWithReplies = await Promise.all(
    storedPosts.map(async storedPost => {
      const post = requireEventPost(storedPost);
      return { post, replies: await postReplies(ctx, post._id).collect() };
    })
  );
  return Promise.all(
    postsWithReplies.map(({ post, replies }) =>
      presentEventPostWithReplies(ctx, personId, canManage, post, replies)
    )
  );
}

export async function presentMixedEventFeedPost(
  ctx: QueryCtx,
  personId: Id<'persons'>,
  canManage: boolean,
  storedPost: Doc<'posts'>,
  preview: Awaited<ReturnType<typeof readFeedReplyPreview>>
) {
  const post = requireEventPost(storedPost);
  return {
    ...(await presentEventPostWithReplies(
      ctx,
      personId,
      canManage,
      post,
      preview.replies
    )),
    replyCountIsLowerBound: preview.replyCountIsLowerBound,
  };
}
