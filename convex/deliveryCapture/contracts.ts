import { v } from 'convex/values';

export const deliveryChannel = v.union(
  v.literal('email'),
  v.literal('push'),
  v.literal('discord'),
  v.literal('webhook')
);

export const deliveryMessage = {
  channel: deliveryChannel,
  recipient: v.string(),
  message: v.string(),
  fail: v.optional(v.boolean()),
};
