import { v } from 'convex/values';
import { contextFields, kind } from '../groupTools/contracts';
import { post as groupPost } from '../groupPosts/contracts';
import { eventFeedPost } from '../posts/feedPresentation';

const pinFields = {
  pinnedAt: v.optional(v.number()),
  pinRevision: v.number(),
  canPin: v.boolean(),
};
const postFields = {
  kind: v.literal('POST'),
  id: v.id('posts'),
  createdAt: v.number(),
  ...pinFields,
};
export const feedItem = v.union(
  v.object({
    ...postFields,
    scope: v.literal('GROUP'),
    post: groupPost,
  }),
  v.object({
    ...postFields,
    scope: v.literal('EVENT'),
    post: eventFeedPost,
  }),
  v.object({
    kind,
    id: v.id('groupTools'),
    title: v.string(),
    description: v.string(),
    createdAt: v.number(),
    ...pinFields,
  })
);

export const feedContext = contextFields;
export const feedItemRef = v.union(
  v.object({ kind: v.literal('POST'), id: v.id('posts') }),
  v.object({ kind, id: v.id('groupTools') })
);
