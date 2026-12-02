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
import {
  presentMixedGroupFeedPost,
  readMixedGroupPostDetails,
} from '../groupPosts/model';
import { contentContext, type ContentContext } from '../groupTools/context';
import { getPolicy } from '../groupTools/policy';
import { discussionPermissions } from '../lib/discussionAccess';
import { pinnedPosts } from '../posts/controls';
import {
  presentMixedEventFeedPost,
  readFeedReplyPreview,
} from '../posts/feedPresentation';
import schema from '../schema';
import { feedContext, feedItem } from './contracts';
import { pinnedTools, toolPin } from './toolPins';

// Leave headroom under Convex's read budget even when every card includes a
// reply preview whose documents approach the discussion payload limit.
const FEED_SOURCE_READ_LIMIT = 10;
const toolKinds = ['FORM', 'POLL', 'LIST'] as const;
type FeedSource =
  | { kind: 'POST'; doc: Doc<'posts'> }
  | { kind: 'TOOL'; doc: Doc<'groupTools'>; pin?: Doc<'contentFeedToolPins'> };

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

async function prepareFeedSource(
  ctx: QueryCtx,
  personId: Id<'persons'>,
  row: FeedSource
) {
  if (row.kind === 'TOOL')
    return { ...row, pin: row.pin ?? (await toolPin(ctx, row.doc._id)) };
  if (row.doc.groupId)
    return {
      ...row,
      scope: 'GROUP' as const,
      details: await readMixedGroupPostDetails(ctx, personId, row.doc._id),
    };
  return {
    ...row,
    scope: 'EVENT' as const,
    preview: await readFeedReplyPreview(ctx, row.doc._id),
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

async function presentFeedSources(
  ctx: QueryCtx,
  personId: Id<'persons'>,
  canManage: boolean,
  rows: FeedSource[]
) {
  // Finish indexed reads before doing Better Auth component lookups.
  const prepared = await Promise.all(
    rows.map(row => prepareFeedSource(ctx, personId, row))
  );
  return Promise.all(
    prepared.map(async row => {
      if (row.kind === 'TOOL') return toFeedTool(row.doc, canManage, row.pin);
      const fields = {
        kind: row.kind,
        id: row.doc._id,
        createdAt: row.doc._creationTime,
        pinnedAt: row.doc.pinnedAt,
        pinRevision: row.doc.pinRevision ?? 0,
        canPin: canManage,
      };
      return row.scope === 'GROUP'
        ? {
            ...fields,
            scope: row.scope,
            post: await presentMixedGroupFeedPost(
              ctx,
              personId,
              canManage,
              row.doc,
              row.details
            ),
          }
        : {
            ...fields,
            scope: row.scope,
            post: await presentMixedEventFeedPost(
              ctx,
              personId,
              canManage,
              row.doc,
              row.preview
            ),
          };
    })
  );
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
    ).paginate({
      ...paginationOpts,
      numItems: Math.min(paginationOpts.numItems, FEED_SOURCE_READ_LIMIT - 1),
      maximumRowsRead: FEED_SOURCE_READ_LIMIT,
    });
    return {
      ...result,
      page: await presentFeedSources(ctx, personId, canManage, result.page),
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
          ? { kind: 'TOOL' as const, doc: tool, pin }
          : null;
      })
    );
    const items = await presentFeedSources(ctx, personId, canManage, [
      ...posts.map(doc => ({ kind: 'POST' as const, doc })),
      ...tools.filter(tool => tool !== null),
    ]);
    return items.sort((a, b) => (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0));
  },
});
