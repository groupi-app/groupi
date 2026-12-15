import { groupEventNotificationAccess } from './eventAccess';
import { isGeneralNotificationMethod } from './contracts';
import { canReadGroupDiscussion } from '../lib/notifications';
import { groupNotificationReferences } from '../groupInvites/notificationProjection';
import { internalQuery, query } from '../_generated/server';
import { v } from 'convex/values';
import { getCurrentPerson, authComponent, AuthUserId } from '../auth';

/**
 * Notifications queries for the Convex backend
 *
 * These functions handle notification data retrieval with proper authentication.
 */

/**
 * Get paginated notifications for current user
 */
export const fetchNotificationsForPerson = query({
  args: {
    limit: v.optional(v.number()),
    cursor: v.optional(v.string()),
    _traceId: v.optional(v.string()),
  },
  handler: async (ctx, { limit = 20, cursor }) => {
    const currentPerson = await getCurrentPerson(ctx);
    if (!currentPerson) {
      return { notifications: [], nextCursor: null };
    }

    const page = await ctx.db
      .query('notifications')
      .withIndex('by_person', q => q.eq('personId', currentPerson._id))
      .order('desc')
      .paginate({ cursor: cursor ?? null, numItems: limit });

    const notifications = page.page;

    // Enrich notifications with related data
    const enrichedNotifications = [];
    for (const notification of notifications) {
      const {
        event: eventDoc,
        canRead,
        removalNotice,
      } = await groupEventNotificationAccess(ctx, notification);
      const event =
        canRead && eventDoc
          ? { id: eventDoc._id, title: eventDoc.title }
          : null;
      const canReadPost =
        canRead &&
        (!notification.groupId ||
          !notification.postId ||
          (await canReadGroupDiscussion(ctx, notification)));
      // Get post if exists
      let post = null;
      if (notification.postId && canReadPost) {
        const postDoc = await ctx.db.get(notification.postId);
        if (postDoc) {
          post = { id: postDoc._id, title: postDoc.title };
        }
      }

      // Get author if exists using Better Auth component
      let author = null;
      if (notification.authorId && canReadPost) {
        const authorPerson = await ctx.db.get(notification.authorId);
        if (authorPerson) {
          // Use Better Auth component to look up user data
          const authorUser = await authComponent.getAnyUserById(
            ctx,
            authorPerson.userId as AuthUserId
          );
          author = {
            id: authorPerson._id,
            userId: authorPerson.userId,
            user: authorUser
              ? {
                  name: authorUser.name || null,
                  email: notification.groupId ? null : authorUser.email,
                  image: authorUser.image || null,
                  username: authorUser.username || null,
                }
              : {
                  name: null,
                  email: null,
                  image: null,
                  username: null,
                },
          };
        }
      }

      enrichedNotifications.push({
        ...notification,
        groupEventRemovalNotice: removalNotice,
        ...(!canRead
          ? {
              eventId: undefined,
              postId: undefined,
              authorId: undefined,
              groupId: undefined,
              datetime: undefined,
              rsvp: undefined,
            }
          : {}),
        ...(await groupNotificationReferences(ctx, notification)),
        ...(!canReadPost ? { group: null } : {}),
        id: notification._id,
        createdAt: notification._creationTime,
        event,
        post,
        author,
      });
    }

    return {
      notifications: enrichedNotifications,
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});

/**
 * Get unread notification count for current user
 */
export const getUnreadNotificationCount = query({
  args: {
    _traceId: v.optional(v.string()),
  },
  handler: async ctx => {
    const currentPerson = await getCurrentPerson(ctx);
    if (!currentPerson) {
      return { count: 0 };
    }

    const unreadNotifications = await ctx.db
      .query('notifications')
      .withIndex('by_person_read', q =>
        q.eq('personId', currentPerson._id).eq('read', false)
      )
      .collect();

    return { count: unreadNotifications.length };
  },
});

/**
 * Get user's notification settings
 */
export const fetchUserNotificationSettings = query({
  args: {
    _traceId: v.optional(v.string()),
  },
  handler: async ctx => {
    const currentPerson = await getCurrentPerson(ctx);
    if (!currentPerson) {
      return null;
    }

    // Get person settings
    const personSettings = await ctx.db
      .query('personSettings')
      .withIndex('by_person', q => q.eq('personId', currentPerson._id))
      .first();

    if (!personSettings) {
      // Return default settings if none exist
      return {
        emailNotifications: true,
        pushNotifications: true,
        notificationMethods: [],
      };
    }

    // Get all notification methods for this person
    const notificationMethods = (
      await ctx.db
        .query('notificationMethods')
        .withIndex('by_settings', q => q.eq('settingsId', personSettings._id))
        .collect()
    ).filter(isGeneralNotificationMethod);

    // Enrich notification methods with their settings
    const enrichedMethods = await Promise.all(
      notificationMethods.map(async method => {
        // Get notification settings for this method
        const methodSettings = await ctx.db
          .query('notificationSettings')
          .withIndex('by_method', q => q.eq('methodId', method._id))
          .collect();

        // Group settings by notification type
        const notifications = methodSettings.map(setting => ({
          notificationType: setting.notificationType,
          enabled: setting.enabled,
        }));

        return {
          id: method._id,
          type: method.type,
          value: method.value,
          enabled: method.enabled,
          name: method.name,
          notifications,
          webhookFormat: method.webhookFormat,
          customTemplate: method.customTemplate,
          webhookHeaders: method.webhookHeaders,
        };
      })
    );

    // Determine overall notification preferences
    const hasEnabledEmailMethod = enrichedMethods.some(
      method => method.type === 'EMAIL' && method.enabled
    );
    const hasEnabledPushMethod = enrichedMethods.some(
      method => method.type === 'PUSH' && method.enabled
    );

    return {
      emailNotifications: hasEnabledEmailMethod,
      pushNotifications: hasEnabledPushMethod,
      notificationMethods: enrichedMethods,
    };
  },
});

/** Check the recipient's current Group Event access just before external delivery. */
export const canDeliverEventNotification = internalQuery({
  args: {
    notificationId: v.id('notifications'),
    contextFreeRemovalNotice: v.optional(v.boolean()),
  },
  returns: v.boolean(),
  handler: async (ctx, { notificationId, contextFreeRemovalNotice }) => {
    const notification = await ctx.db.get(notificationId);
    if (!notification) return false;
    const access = await groupEventNotificationAccess(ctx, notification);
    return (
      access.canDeliver &&
      (!access.removalNotice || contextFreeRemovalNotice === true)
    );
  },
});
