import { v } from 'convex/values';

export const creationPolicy = v.union(
  v.literal('MANAGERS'),
  v.literal('MEMBERS')
);

export const creationContext = v.object({
  policy: creationPolicy,
  canCreate: v.boolean(),
  canManagePolicy: v.boolean(),
});
