import {
  paginationOptsValidator,
  paginationResultValidator,
} from 'convex/server';
import { ConvexError, v } from 'convex/values';
import { mergedStream, stream } from 'convex-helpers/server/stream';
import { query } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { requireAuth } from '../auth';
import { present as presentGroupPost } from '../groupPosts/model';
import { contentContext, type ContentContext } from '../groupTools/context';
import { getPolicy } from '../groupTools/policy';
import { discussionPermissions } from '../lib/discussionAccess';
import { pinnedPosts } from '../posts/controls';
import { presentEventFeedPost } from '../posts/feedPresentation';
import schema from '../schema';
import { feedContext, feedItem } from './contracts';
import { pinnedTools, toolPin } from './toolPins';

const toolKinds = ['FORM', 'POLL', 'LIST'] as const;
type FeedSource =
  | { kind: 'POST'; doc: Doc<'posts'> }
  | { kind: 'TOOL'; doc: Doc<'groupTools'> };

async function getFeedAccess(ctx: QueryCtx, context: ContentContext) {
  const { person } = await requireAuth(ctx);
  const owner = contentContext(context);
  const { canManage } = await discussionPermissions(ctx, owner, person._id);
  if (owner.eventId && !(await ctx.db.get(owner.eventId)))
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Event not found.' });
  const groupId = owner.groupId;
  const kinds = groupId
    ? (await Promise.all(toolKinds.map(kind => getPolicy(ctx, groupId, kind))))
        .filter(policy => policy.enabled)
        .map(policy => policy.kind)
    : toolKinds;
  return { owner, personId: person._id, canManage, kinds };
}

async function toFeedPost(
  ctx: QueryCtx,
  personId: Id<'persons'>,
  canManage: boolean,
  doc: Doc<'posts'>
) {
  const fields = {
    kind: 'POST' as const,
    id: doc._id,
    createdAt: doc._creationTime,
    pinnedAt: doc.pinnedAt,
    pinRevision: doc.pinRevision ?? 0,
    canPin: canManage,
  };
  return doc.groupId
    ? {
        ...fields,
        scope: 'GROUP' as const,
        post: await presentGroupPost(ctx, personId, doc),
      }
    : {
        ...fields,
        scope: 'EVENT' as const,
        post: await presentEventFeedPost(ctx, personId, canManage, doc),
      };
}

function toFeedTool(
  tool: Doc<'groupTools'>,
  canPin: boolean,
  pin: Doc<'contentFeedToolPins'> | null
) {
  return {
    kind: tool.kind,
    id: tool._id,
    title: tool.title,
    description: tool.description,
    createdAt: tool._creationTime,
    pinnedAt: pin?.pinnedAt,
    pinRevision: pin?.pinRevision ?? 0,
    canPin,
  };
}

function validCursor(ctx: QueryCtx, value: string | null | undefined) {
  if (value == null || value === '[]') return true;
  if (value.length > 256) return false;
  try {
    const decoded: unknown = JSON.parse(value);
    return (
      Array.isArray(decoded) &&
      decoded.length === 2 &&
      typeof decoded[0] === 'number' &&
      Number.isFinite(decoded[0]) &&
      typeof decoded[1] === 'string' &&
      (ctx.db.normalizeId('posts', decoded[1]) !== null ||
        ctx.db.normalizeId('groupTools', decoded[1]) !== null)
    );
  } catch {
    return false;
  }
}

export const list = query({
  args: { ...feedContext, paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(feedItem),
  handler: async (ctx, { paginationOpts, ...context }) => {
    if (
      !Number.isSafeInteger(paginationOpts.numItems) ||
      paginationOpts.numItems < 1 ||
      paginationOpts.numItems > 50 ||
      !validCursor(ctx, paginationOpts.cursor) ||
      !validCursor(ctx, paginationOpts.endCursor)
    )
      throw new ConvexError({
        code: 'VALIDATION_ERROR',
        message: 'Invalid content feed page size or cursor.',
      });

    const { owner, personId, canManage, kinds } = await getFeedAccess(
      ctx,
      context
    );
    const db = stream(ctx.db, schema);
    const posts = owner.eventId
      ? db
          .query('posts')
          .withIndex('by_event_and_pinnedAt', q =>
            q.eq('eventId', owner.eventId).eq('pinnedAt', undefined)
          )
      : db
          .query('posts')
          .withIndex('by_groupId_and_pinnedAt', q =>
            q.eq('groupId', owner.groupId).eq('pinnedAt', undefined)
          );
    const feedPins = new Set(
      (await pinnedTools(ctx, owner)).map(pin => pin.toolId)
    );
    const tools = kinds.map(kind => {
      const source = owner.eventId
        ? db
            .query('groupTools')
            .withIndex('by_eventId_and_kind', q =>
              q.eq('eventId', owner.eventId).eq('kind', kind)
            )
        : db
            .query('groupTools')
            .withIndex('by_groupId_and_kind', q =>
              q.eq('groupId', owner.groupId).eq('kind', kind)
            );
      return source
        .order('desc')
        .filterWith(async tool => !feedPins.has(tool._id))
        .map<FeedSource>(async doc => ({ kind: 'TOOL', doc }));
    });
    // A shared chronological key covers the existing tables with no backfill.
    // The id breaks ties across kinds, even for equal creation timestamps.
    const result = await mergedStream(
      [
        posts
          .order('desc')
          .map<FeedSource>(async doc => ({ kind: 'POST', doc })),
        ...tools,
      ],
      ['_creationTime', '_id']
    ).paginate({ ...paginationOpts, maximumRowsRead: 100 });
    const items = await Promise.all(
      result.page.map(async row =>
        row.kind === 'POST'
          ? toFeedPost(ctx, personId, canManage, row.doc)
          : toFeedTool(row.doc, canManage, await toolPin(ctx, row.doc._id))
      )
    );
    return {
      ...result,
      page: items.filter(
        item =>
          item.kind !== 'POST' ||
          item.scope === 'GROUP' ||
          item.post.author !== null
      ),
    };
  },
});

export const listPinned = query({
  args: feedContext,
  returns: v.array(feedItem),
  handler: async (ctx, context) => {
    const { owner, personId, canManage, kinds } = await getFeedAccess(
      ctx,
      context
    );
    const [posts, pins] = await Promise.all([
      pinnedPosts(ctx, owner),
      pinnedTools(ctx, owner),
    ]);
    const tools = await Promise.all(
      pins.map(async pin => {
        const tool = await ctx.db.get(pin.toolId);
        return tool && kinds.includes(tool.kind)
          ? toFeedTool(tool, canManage, pin)
          : null;
      })
    );
    const postItems = await Promise.all(
      posts.map(doc => toFeedPost(ctx, personId, canManage, doc))
    );
    return [...postItems, ...tools.filter(tool => tool !== null)].sort(
      (a, b) => (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0)
    );
  },
});
