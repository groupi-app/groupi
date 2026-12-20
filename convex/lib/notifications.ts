import { getEffectiveEventMemberships } from './memberCount';
import { canAccessGroupMemberContent } from '../groups/contentAccess';
import { safeDiscussionContent } from '../../packages/shared/src/utils/discussion-content';
import { checkIsBlocked } from './privacy';
import { Id } from '../_generated/dataModel';
import { MutationCtx, QueryCtx } from '../_generated/server';
import { internal } from '../_generated/api';
import {
  authComponent,
  AuthUserId,
  getEventMembershipForPerson,
} from '../auth';
import { makeFunctionReference } from 'convex/server';
import { MAX_ACTIVE_PUSH_DEVICES } from '../pushNotifications/constants';
import {
  groupEventRemovalMessage,
  isGroupEventRemovalNotice,
} from '../notifications/eventAccess';
import { scheduleDiscordDm } from '../notifications/discordDm';

/**
 * Check if a person has muted an event
 */
export async function isEventMutedByPerson(
  ctx: MutationCtx | QueryCtx,
  personId: Id<'persons'>,
  eventId: Id<'events'>
): Promise<boolean> {
  const mute = await ctx.db
    .query('mutedEvents')
    .withIndex('by_person_event', q =>
      q.eq('personId', personId).eq('eventId', eventId)
    )
    .first();
  return !!mute;
}

/**
 * Check if a person has muted a post
 */
export async function isPostMutedByPerson(
  ctx: MutationCtx | QueryCtx,
  personId: Id<'persons'>,
  postId: Id<'posts'>
): Promise<boolean> {
  const mute = await ctx.db
    .query('mutedPosts')
    .withIndex('by_person_post', q =>
      q.eq('personId', personId).eq('postId', postId)
    )
    .first();
  return !!mute;
}

/**
 * Check if a notification should be skipped due to muting
 * Checks both event-level and post-level muting
 */
export async function shouldSkipNotificationDueToMute(
  ctx: MutationCtx | QueryCtx,
  personId: Id<'persons'>,
  eventId?: Id<'events'>,
  postId?: Id<'posts'>
): Promise<boolean> {
  // Check post mute first (more specific)
  if (postId) {
    const postMuted = await isPostMutedByPerson(ctx, personId, postId);
    if (postMuted) return true;
  }

  // Check event mute
  if (eventId) {
    const eventMuted = await isEventMutedByPerson(ctx, personId, eventId);
    if (eventMuted) return true;
  }

  return false;
}

/**
 * Check if a person has Do Not Disturb status enabled
 * DND suppresses external delivery; inbox records remain available
 */
export async function isPersonInDndMode(
  ctx: MutationCtx | QueryCtx,
  personId: Id<'persons'>
): Promise<boolean> {
  const person = await ctx.db.get(personId);
  if (!person) return false;

  // Check if status is DND
  if (person.status !== 'DO_NOT_DISTURB') return false;

  // Check if status has expired
  const now = Date.now();
  if (person.statusExpiresAt && now >= person.statusExpiresAt) {
    // Status expired, not in DND mode
    return false;
  }

  return true;
}

/**
 * Check if notification should be skipped due to DND or muting
 * Combines both checks for convenience
 */
export async function shouldSkipNotification(
  ctx: MutationCtx | QueryCtx,
  personId: Id<'persons'>,
  eventId?: Id<'events'>,
  postId?: Id<'posts'>
): Promise<{ skip: boolean; reason?: 'dnd' | 'muted' }> {
  // Check DND first
  const isInDnd = await isPersonInDndMode(ctx, personId);
  if (isInDnd) {
    return { skip: true, reason: 'dnd' };
  }

  // Check muting
  const isMuted = await shouldSkipNotificationDueToMute(
    ctx,
    personId,
    eventId,
    postId
  );
  if (isMuted) {
    return { skip: true, reason: 'muted' };
  }

  return { skip: false };
}

/**
 * Pre-fetched message context for batch notification scenarios.
 * Avoids redundant event/post/author lookups when sending to multiple recipients.
 */
interface PreFetchedMessageContext {
  groupEventRemovalNotice?: boolean;
  groupTitle?: string;
  announcementTitle?: string;
  announcementMessage?: string;
  eventTitle?: string;
  postTitle?: string;
  authorName?: string;
  notificationUrl?: string;
}

async function batchGetMutedEventPersonIds(
  ctx: MutationCtx | QueryCtx,
  eventId: Id<'events'>
): Promise<Set<string>> {
  const mutes = await ctx.db
    .query('mutedEvents')
    .withIndex('by_event', q => q.eq('eventId', eventId))
    .collect();
  return new Set(mutes.map(m => m.personId as string));
}

async function batchGetMutedPostPersonIds(
  ctx: MutationCtx | QueryCtx,
  postId: Id<'posts'>
): Promise<Set<string>> {
  const mutes = await ctx.db
    .query('mutedPosts')
    .withIndex('by_post', q => q.eq('postId', postId))
    .collect();
  return new Set(mutes.map(m => m.personId as string));
}

async function batchGetPersonDndStatus(
  ctx: MutationCtx | QueryCtx,
  personIds: Id<'persons'>[]
): Promise<Map<string, boolean>> {
  const results = new Map<string, boolean>();
  const persons = await Promise.all(personIds.map(id => ctx.db.get(id)));
  const now = Date.now();
  for (let i = 0; i < personIds.length; i++) {
    const person = persons[i];
    if (!person || person.status !== 'DO_NOT_DISTURB') {
      results.set(personIds[i] as string, false);
      continue;
    }
    const expired =
      person.statusExpiresAt !== undefined && now >= person.statusExpiresAt;
    results.set(personIds[i] as string, !expired);
  }
  return results;
}

async function fetchMessageContext(
  ctx: MutationCtx,
  data: {
    type: NotificationType;
    authorId?: Id<'persons'>;
    groupId?: Id<'groups'>;
    groupInviteId?: Id<'groupInvites'>;
    groupApplicationId?: Id<'groupApplications'>;
    eventId?: Id<'events'>;
    postId?: Id<'posts'>;
    rsvp?: RsvpStatus;
  }
): Promise<PreFetchedMessageContext> {
  const [event, post, authorPerson, group] = await Promise.all([
    data.eventId ? ctx.db.get(data.eventId) : undefined,
    data.postId ? ctx.db.get(data.postId) : undefined,
    data.authorId ? ctx.db.get(data.authorId) : undefined,
    data.groupId ? ctx.db.get(data.groupId) : undefined,
  ]);

  let authorName: string | undefined;
  if (authorPerson) {
    try {
      const authorUser = await authComponent.getAnyUserById(
        ctx,
        authorPerson.userId as AuthUserId
      );
      authorName =
        authorUser?.name ||
        (data.groupId ? authorUser?.username : authorUser?.email) ||
        undefined;
    } catch {
      // Auth component may not be registered in test environments
    }
  }

  const notificationUrl = buildNotificationUrl(
    data.type,
    data.eventId as string | undefined,
    data.postId as string | undefined,
    data.groupId as string | undefined
  );

  return {
    eventTitle: event?.title ?? group?.name,
    groupTitle: group?.name,
    postTitle: post?.title,
    authorName,
    notificationUrl,
  };
}

/**
 * Notification types matching the schema
 */
export type NotificationType =
  | 'EVENT_EDITED'
  | 'NEW_POST'
  | 'NEW_REPLY'
  | 'DATE_CHOSEN'
  | 'DATE_CHANGED'
  | 'DATE_RESET'
  | 'EVENT_APPLICATION_RECEIVED'
  | 'EVENT_APPLICATION_APPROVED'
  | 'EVENT_APPLICATION_DECLINED'
  | 'USER_JOINED'
  | 'USER_LEFT'
  | 'USER_PROMOTED'
  | 'USER_DEMOTED'
  | 'USER_RSVP'
  | 'USER_MENTIONED'
  | 'EVENT_REMINDER'
  | 'FRIEND_REQUEST_RECEIVED'
  | 'FRIEND_REQUEST_ACCEPTED'
  | 'GROUP_INVITE_RECEIVED'
  | 'GROUP_INVITE_ACCEPTED'
  | 'GROUP_MEMBER_REMOVED'
  | 'GROUP_ANNOUNCEMENT'
  | 'GROUP_MEMBER_BANNED'
  | 'GROUP_APPLICATION_RECEIVED'
  | 'GROUP_APPLICATION_APPROVED'
  | 'GROUP_APPLICATION_DECLINED'
  | 'GROUP_ONBOARDING_REQUIRED'
  | 'GROUP_DISCORD_SYNC_BLOCKED'
  | 'EVENT_INVITE_RECEIVED'
  | 'EVENT_INVITE_ACCEPTED'
  | 'ADDON_CONFIG_RESET'
  | 'ADDON_AUTOMATION';

export type RsvpStatus = 'YES' | 'MAYBE' | 'NO' | 'PENDING';

/**
 * Extract person IDs from mentions in HTML content
 * Mentions are formatted as: <span class="mention" data-id="personId">@label</span>
 */
export function extractMentionedPersonIds(content: string): string[] {
  try {
    return safeDiscussionContent(content).mentions;
  } catch {
    return [];
  }
}

/**
 * Notify mentioned users in a post or reply
 * Skips the author and users who have muted the event/post
 */
export async function notifyMentionedUsers(
  ctx: MutationCtx,
  data: {
    content: string;
    authorId: Id<'persons'>;
    eventId?: Id<'events'>;
    groupId?: Id<'groups'>;
    postId: Id<'posts'>;
  }
): Promise<{ sent: number; skipped: number }> {
  if (data.groupId) {
    const ids = extractMentionedPersonIds(data.content)
      .map(id => ctx.db.normalizeId('persons', id))
      .filter((id): id is Id<'persons'> => id !== null);
    const result = await notifyGroupDiscussionRecipients(
      ctx,
      { ...data, groupId: data.groupId, type: 'USER_MENTIONED' },
      ids
    );
    return { sent: result.sent.length, skipped: result.skippedMuted };
  }
  const eventId = data.eventId;
  if (!eventId) return { sent: 0, skipped: 0 };
  const mentionedPersonIds = extractMentionedPersonIds(data.content);

  const filteredIds = mentionedPersonIds.filter(
    id => id !== (data.authorId as string)
  );
  if (filteredIds.length === 0) {
    return { sent: 0, skipped: 0 };
  }

  const personIds = filteredIds
    .map(id => ctx.db.normalizeId('persons', id))
    .filter((id): id is Id<'persons'> => id !== null);

  const event = await ctx.db.get(eventId);
  const currentEventMemberships = [];
  if (event?.category === 'GROUP') {
    for (const id of personIds)
      currentEventMemberships.push(
        await getEventMembershipForPerson(ctx, eventId, id)
      );
  }

  const [
    persons,
    memberships,
    mutedEventPersonIds,
    mutedPostPersonIds,
    messageCtx,
  ] = await Promise.all([
    Promise.all(personIds.map(id => ctx.db.get(id))),
    event?.category === 'GROUP'
      ? Promise.resolve(currentEventMemberships)
      : Promise.all(
          personIds.map(id =>
            ctx.db
              .query('memberships')
              .withIndex('by_person_event', q =>
                q.eq('personId', id).eq('eventId', eventId)
              )
              .first()
          )
        ),
    batchGetMutedEventPersonIds(ctx, eventId),
    batchGetMutedPostPersonIds(ctx, data.postId),
    fetchMessageContext(ctx, {
      type: 'USER_MENTIONED',
      authorId: data.authorId,
      eventId: eventId,
      postId: data.postId,
    }),
  ]);

  let sent = 0;
  let skipped = 0;

  for (let i = 0; i < personIds.length; i++) {
    const personId = personIds[i];
    const person = persons[i];
    const membership = memberships[i];

    if (
      !person ||
      !membership ||
      (await checkIsBlocked(ctx, data.authorId, personId))
    ) {
      skipped++;
      continue;
    }

    const pid = personId as string;
    if (mutedPostPersonIds.has(pid) || mutedEventPersonIds.has(pid)) {
      skipped++;
      continue;
    }

    await createNotification(
      ctx,
      {
        personId,
        type: 'USER_MENTIONED',
        authorId: data.authorId,
        eventId: eventId,
        postId: data.postId,
      },
      { messageContext: messageCtx }
    );
    sent++;
  }

  return { sent, skipped };
}

/**
 * Get enabled email addresses for a person and notification type
 * Returns an array of email addresses that should receive this notification
 */
async function getEnabledEmailsForNotification(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  notificationType: NotificationType
): Promise<string[]> {
  // Get person's settings
  const settings = await ctx.db
    .query('personSettings')
    .withIndex('by_person', q => q.eq('personId', personId))
    .first();

  if (!settings) {
    return [];
  }

  // Get all notification methods for this person
  const methods = await ctx.db
    .query('notificationMethods')
    .withIndex('by_settings', q => q.eq('settingsId', settings._id))
    .collect();

  // Filter to enabled EMAIL methods
  const emailMethods = methods.filter(m => m.type === 'EMAIL' && m.enabled);

  if (emailMethods.length === 0) {
    return [];
  }

  // Check if notification type is enabled for each email method
  const enabledEmails: string[] = [];

  for (const method of emailMethods) {
    // Check if there's a specific setting for this notification type
    const typeSetting = await ctx.db
      .query('notificationSettings')
      .withIndex('by_type_method', q =>
        q.eq('notificationType', notificationType).eq('methodId', method._id)
      )
      .first();

    // If there's a setting, use it; otherwise default to enabled
    const isEnabled = typeSetting ? typeSetting.enabled : true;

    if (isEnabled) {
      enabledEmails.push(method.value);
    }
  }

  return enabledEmails;
}

/**
 * Context data for generating notification messages
 */
export interface NotificationMessageContext {
  groupEventRemovalNotice?: boolean;
  type: NotificationType;
  groupTitle?: string;
  announcementTitle?: string;
  announcementMessage?: string;
  eventTitle?: string;
  authorName?: string;
  postTitle?: string;
  rsvp?: RsvpStatus;
  notificationUrl?: string;
}

function getRsvpDisplayText(rsvp: RsvpStatus): string {
  switch (rsvp) {
    case 'YES':
      return 'Yes';
    case 'MAYBE':
      return 'Maybe';
    case 'NO':
      return 'No';
    case 'PENDING':
      return 'No response';
  }
}

/**
 * Generate email subject for a notification type
 */
export function getNotificationEmailSubject(
  ctx: NotificationMessageContext
): string {
  if (ctx.groupEventRemovalNotice) return groupEventRemovalMessage;
  const { type, eventTitle, authorName, postTitle, groupTitle } = ctx;
  const prefix = eventTitle ? `[${eventTitle}] ` : '';

  if (type === 'EVENT_EDITED' && ctx.groupTitle && postTitle)
    return `${authorName || 'Someone'} updated the post "${postTitle}"`;
  switch (type) {
    case 'NEW_POST':
      return postTitle
        ? `${prefix}${authorName || 'Someone'} posted "${postTitle}"`
        : `${prefix}New post`;
    case 'NEW_REPLY':
      return postTitle
        ? `${prefix}${authorName || 'Someone'} replied to "${postTitle}"`
        : `${prefix}New reply`;
    case 'EVENT_EDITED':
      return `${prefix}Event updated`;
    case 'DATE_CHOSEN':
      return `${prefix}Event date chosen`;
    case 'DATE_CHANGED':
      return `${prefix}Event date changed`;
    case 'DATE_RESET':
      return `${prefix}Event date reset`;
    case 'EVENT_APPLICATION_RECEIVED':
      return 'New event application';
    case 'EVENT_APPLICATION_APPROVED':
      return 'Your event application was approved';
    case 'EVENT_APPLICATION_DECLINED':
      return 'Your event application was declined';
    case 'USER_JOINED':
      return authorName
        ? `${prefix}${authorName} joined`
        : `${prefix}New attendee`;
    case 'USER_LEFT':
      return authorName
        ? `${prefix}${authorName} left`
        : `${prefix}Attendee left`;
    case 'USER_PROMOTED':
      return `${prefix}You were promoted to moderator`;
    case 'USER_DEMOTED':
      return `${prefix}Your moderator role was removed`;
    case 'USER_RSVP':
      return authorName
        ? `${prefix}${authorName} updated their RSVP`
        : `${prefix}RSVP update`;
    case 'USER_MENTIONED':
      return postTitle
        ? `${prefix}${authorName || 'Someone'} mentioned you in "${postTitle}"`
        : `${prefix}You were mentioned`;
    case 'EVENT_REMINDER':
      return `${prefix}Event reminder`;
    case 'FRIEND_REQUEST_RECEIVED':
      return authorName
        ? `${authorName} sent you a friend request`
        : 'New friend request';
    case 'FRIEND_REQUEST_ACCEPTED':
      return authorName
        ? `${authorName} accepted your friend request`
        : 'Friend request accepted';
    case 'GROUP_INVITE_RECEIVED':
      return `${authorName || 'Someone'} invited you to ${groupTitle || 'a Group'}`;
    case 'GROUP_MEMBER_REMOVED':
      return 'You were removed from a Group';
    case 'GROUP_APPLICATION_RECEIVED':
      return `New application to ${groupTitle || 'a Group'}`;
    case 'GROUP_APPLICATION_APPROVED':
      return `Your application to ${groupTitle || 'a Group'} was approved`;
    case 'GROUP_APPLICATION_DECLINED':
      return `Your application to ${groupTitle || 'a Group'} was declined`;
    case 'GROUP_ANNOUNCEMENT':
      return ctx.announcementTitle || 'Group announcement';
    case 'GROUP_DISCORD_SYNC_BLOCKED':
      return 'Discord synchronization needs attention. Open Group Discord settings to check permissions and retry.';
    case 'GROUP_ONBOARDING_REQUIRED':
      return 'Complete required Group onboarding to access member content.';
    case 'GROUP_MEMBER_BANNED':
      return 'You were banned from a Group';
    case 'GROUP_INVITE_ACCEPTED':
      return `${authorName || 'Someone'} accepted your invitation to ${groupTitle || 'a Group'}`;
    case 'EVENT_INVITE_RECEIVED':
      return authorName
        ? `${prefix}${authorName} invited you`
        : `${prefix}You've been invited`;
    case 'EVENT_INVITE_ACCEPTED':
      return authorName
        ? `${prefix}${authorName} accepted your invite`
        : `${prefix}Your invite was accepted`;
    case 'ADDON_CONFIG_RESET':
      return `${prefix}Add-on updated — please resubmit`;
    case 'ADDON_AUTOMATION':
      return `${prefix}Add-on notification`;
    default:
      return `${prefix}Notification`;
  }
}

/**
 * Generate descriptive message for a notification (used in email body and webhooks)
 */
function getNotificationMessage(ctx: NotificationMessageContext): string {
  if (ctx.groupEventRemovalNotice) return groupEventRemovalMessage;
  const { type, eventTitle, authorName, postTitle, rsvp } = ctx;
  const author = authorName ? `<strong>${authorName}</strong>` : 'Someone';
  const event = eventTitle ? `<strong>${eventTitle}</strong>` : 'an event';
  const post = postTitle ? `<strong>${postTitle}</strong>` : 'a post';

  if (type === 'EVENT_EDITED' && ctx.groupTitle && postTitle)
    return `${authorName || 'Someone'} updated “${postTitle}” in ${ctx.groupTitle}`;
  switch (type) {
    case 'NEW_POST':
      return postTitle
        ? `${author} created a new post, ${post}, in ${event}`
        : `${author} created a new post in ${event}`;
    case 'NEW_REPLY':
      return postTitle
        ? `${author} replied to ${post} in ${event}`
        : `${author} replied to a thread in ${event}`;
    case 'EVENT_EDITED':
      return `The event ${event} has been updated`;
    case 'DATE_CHOSEN':
      return rsvp
        ? `A date has been chosen for ${event}. Your RSVP was set to <strong>${getRsvpDisplayText(rsvp)}</strong>.`
        : `A date has been chosen for ${event}`;
    case 'DATE_CHANGED':
      return `The date for ${event} has been changed`;
    case 'DATE_RESET':
      return `The date poll for ${event} has been reopened`;
    case 'EVENT_APPLICATION_RECEIVED':
      return 'New event application';
    case 'EVENT_APPLICATION_APPROVED':
      return 'Your event application was approved';
    case 'EVENT_APPLICATION_DECLINED':
      return 'Your event application was declined';
    case 'USER_JOINED':
      return `${author} joined ${event}`;
    case 'USER_LEFT':
      return `${author} left ${event}`;
    case 'USER_PROMOTED':
      return `You have been promoted to moderator of ${event}`;
    case 'USER_DEMOTED':
      return `Your moderator role has been removed from ${event}`;
    case 'USER_RSVP':
      if (rsvp) {
        const rsvpText =
          rsvp === 'YES' ? 'Yes' : rsvp === 'NO' ? 'No' : 'Maybe';
        return `${author} RSVP'd <strong>${rsvpText}</strong> to ${event}`;
      }
      return `${author} updated their RSVP to ${event}`;
    case 'USER_MENTIONED':
      return postTitle
        ? `${author} mentioned you in ${post} in ${event}`
        : `${author} mentioned you in ${event}`;
    case 'EVENT_REMINDER':
      return `Reminder: ${event} is coming up soon!`;
    case 'FRIEND_REQUEST_RECEIVED':
      return `${author} wants to be your friend`;
    case 'FRIEND_REQUEST_ACCEPTED':
      return `${author} accepted your friend request. You're now friends!`;
    case 'GROUP_INVITE_RECEIVED':
      return `${author} invited you to a Group`;
    case 'GROUP_MEMBER_REMOVED':
      return 'You were removed from a Group';
    case 'GROUP_APPLICATION_RECEIVED':
      return 'New Group application';
    case 'GROUP_APPLICATION_APPROVED':
      return 'Your Group application was approved';
    case 'GROUP_APPLICATION_DECLINED':
      return 'Your Group application was declined';
    case 'GROUP_ANNOUNCEMENT':
      return [ctx.announcementTitle, ctx.announcementMessage]
        .filter(Boolean)
        .join(': ');
    case 'GROUP_DISCORD_SYNC_BLOCKED':
      return 'Discord synchronization needs attention. Open Group Discord settings to check permissions and retry.';
    case 'GROUP_ONBOARDING_REQUIRED':
      return 'Complete required Group onboarding to access member content.';
    case 'GROUP_MEMBER_BANNED':
      return 'You were banned from a Group';
    case 'GROUP_INVITE_ACCEPTED':
      return `${author} accepted your Group invitation`;
    case 'EVENT_INVITE_RECEIVED':
      return `${author} invited you to ${event}`;
    case 'EVENT_INVITE_ACCEPTED':
      return `${author} accepted your invite to ${event}`;
    case 'ADDON_CONFIG_RESET':
      return `An add-on in ${event} has been updated. Your previous responses have been cleared — please resubmit.`;
    case 'ADDON_AUTOMATION':
      return `You have a notification from an add-on in ${event}`;
    default:
      return 'You have a new notification';
  }
}

/**
 * Generate markdown message for webhooks (Discord, Slack)
 * Uses **bold** for emphasis
 */
function getNotificationMessageMarkdown(
  ctx: NotificationMessageContext
): string {
  if (ctx.groupEventRemovalNotice) return groupEventRemovalMessage;
  const { type, eventTitle, authorName, postTitle, rsvp } = ctx;
  const author = authorName ? `**${authorName}**` : 'Someone';
  const event = eventTitle ? `**${eventTitle}**` : 'an event';
  const post = postTitle ? `**${postTitle}**` : 'a post';

  if (type === 'EVENT_EDITED' && ctx.groupTitle && postTitle)
    return `${authorName || 'Someone'} updated “${postTitle}” in ${ctx.groupTitle}`;
  switch (type) {
    case 'NEW_POST':
      return postTitle
        ? `${author} created a new post, ${post}, in ${event}`
        : `${author} created a new post in ${event}`;
    case 'NEW_REPLY':
      return postTitle
        ? `${author} replied to ${post} in ${event}`
        : `${author} replied to a thread in ${event}`;
    case 'EVENT_EDITED':
      return `The event ${event} has been updated`;
    case 'DATE_CHOSEN':
      return rsvp
        ? `A date has been chosen for ${event}. Your RSVP was set to **${getRsvpDisplayText(rsvp)}**.`
        : `A date has been chosen for ${event}`;
    case 'DATE_CHANGED':
      return `The date for ${event} has been changed`;
    case 'DATE_RESET':
      return `The date poll for ${event} has been reopened`;
    case 'EVENT_APPLICATION_RECEIVED':
      return 'New event application';
    case 'EVENT_APPLICATION_APPROVED':
      return 'Your event application was approved';
    case 'EVENT_APPLICATION_DECLINED':
      return 'Your event application was declined';
    case 'USER_JOINED':
      return `${author} joined ${event}`;
    case 'USER_LEFT':
      return `${author} left ${event}`;
    case 'USER_PROMOTED':
      return `You have been promoted to moderator of ${event}`;
    case 'USER_DEMOTED':
      return `Your moderator role has been removed from ${event}`;
    case 'USER_RSVP':
      if (rsvp) {
        const rsvpText =
          rsvp === 'YES' ? 'Yes' : rsvp === 'NO' ? 'No' : 'Maybe';
        return `${author} RSVP'd **${rsvpText}** to ${event}`;
      }
      return `${author} updated their RSVP to ${event}`;
    case 'USER_MENTIONED':
      return postTitle
        ? `${author} mentioned you in ${post} in ${event}`
        : `${author} mentioned you in ${event}`;
    case 'EVENT_REMINDER':
      return `Reminder: ${event} is coming up soon!`;
    case 'FRIEND_REQUEST_RECEIVED':
      return `${author} wants to be your friend`;
    case 'FRIEND_REQUEST_ACCEPTED':
      return `${author} accepted your friend request. You're now friends!`;
    case 'GROUP_INVITE_RECEIVED':
      return `${author} invited you to a Group`;
    case 'GROUP_MEMBER_REMOVED':
      return 'You were removed from a Group';
    case 'GROUP_APPLICATION_RECEIVED':
      return 'New Group application';
    case 'GROUP_APPLICATION_APPROVED':
      return 'Your Group application was approved';
    case 'GROUP_APPLICATION_DECLINED':
      return 'Your Group application was declined';
    case 'GROUP_ANNOUNCEMENT':
      return [ctx.announcementTitle, ctx.announcementMessage]
        .filter(Boolean)
        .join(': ');
    case 'GROUP_DISCORD_SYNC_BLOCKED':
      return 'Discord synchronization needs attention. Open Group Discord settings to check permissions and retry.';
    case 'GROUP_ONBOARDING_REQUIRED':
      return 'Complete required Group onboarding to access member content.';
    case 'GROUP_MEMBER_BANNED':
      return 'You were banned from a Group';
    case 'GROUP_INVITE_ACCEPTED':
      return `${author} accepted your Group invitation`;
    case 'EVENT_INVITE_RECEIVED':
      return `${author} invited you to ${event}`;
    case 'EVENT_INVITE_ACCEPTED':
      return `${author} accepted your invite to ${event}`;
    case 'ADDON_CONFIG_RESET':
      return `An add-on in ${event} has been updated. Your previous responses have been cleared — please resubmit.`;
    case 'ADDON_AUTOMATION':
      return `You have a notification from an add-on in ${event}`;
    default:
      return 'You have a new notification';
  }
}

/**
 * Generate plain text message (no formatting) for webhooks that don't support markdown
 */
export function getNotificationMessagePlain(
  ctx: NotificationMessageContext
): string {
  if (ctx.groupEventRemovalNotice) return groupEventRemovalMessage;
  const { type, eventTitle, authorName, postTitle, rsvp } = ctx;
  const author = authorName || 'Someone';
  const event = eventTitle || 'an event';
  const post = postTitle || 'a post';

  if (type === 'EVENT_EDITED' && ctx.groupTitle && postTitle)
    return `${authorName || 'Someone'} updated “${postTitle}” in ${ctx.groupTitle}`;
  switch (type) {
    case 'NEW_POST':
      return postTitle
        ? `${author} created a new post, "${post}", in ${event}`
        : `${author} created a new post in ${event}`;
    case 'NEW_REPLY':
      return postTitle
        ? `${author} replied to "${post}" in ${event}`
        : `${author} replied to a thread in ${event}`;
    case 'EVENT_EDITED':
      return `The event "${event}" has been updated`;
    case 'DATE_CHOSEN':
      return rsvp
        ? `A date has been chosen for "${event}". Your RSVP was set to ${getRsvpDisplayText(rsvp)}.`
        : `A date has been chosen for "${event}"`;
    case 'DATE_CHANGED':
      return `The date for "${event}" has been changed`;
    case 'DATE_RESET':
      return `The date poll for "${event}" has been reopened`;
    case 'EVENT_APPLICATION_RECEIVED':
      return 'New event application';
    case 'EVENT_APPLICATION_APPROVED':
      return 'Your event application was approved';
    case 'EVENT_APPLICATION_DECLINED':
      return 'Your event application was declined';
    case 'USER_JOINED':
      return `${author} joined "${event}"`;
    case 'USER_LEFT':
      return `${author} left "${event}"`;
    case 'USER_PROMOTED':
      return `You have been promoted to moderator of "${event}"`;
    case 'USER_DEMOTED':
      return `Your moderator role has been removed from "${event}"`;
    case 'USER_RSVP':
      if (rsvp) {
        const rsvpText =
          rsvp === 'YES' ? 'Yes' : rsvp === 'NO' ? 'No' : 'Maybe';
        return `${author} RSVP'd ${rsvpText} to "${event}"`;
      }
      return `${author} updated their RSVP to "${event}"`;
    case 'USER_MENTIONED':
      return postTitle
        ? `${author} mentioned you in "${post}" in "${event}"`
        : `${author} mentioned you in "${event}"`;
    case 'EVENT_REMINDER':
      return `Reminder: "${event}" is coming up soon!`;
    case 'FRIEND_REQUEST_RECEIVED':
      return `${author} wants to be your friend`;
    case 'FRIEND_REQUEST_ACCEPTED':
      return `${author} accepted your friend request. You're now friends!`;
    case 'GROUP_INVITE_RECEIVED':
      return `${author} invited you to a Group`;
    case 'GROUP_MEMBER_REMOVED':
      return 'You were removed from a Group';
    case 'GROUP_APPLICATION_RECEIVED':
      return 'New Group application';
    case 'GROUP_APPLICATION_APPROVED':
      return 'Your Group application was approved';
    case 'GROUP_APPLICATION_DECLINED':
      return 'Your Group application was declined';
    case 'GROUP_ANNOUNCEMENT':
      return [ctx.announcementTitle, ctx.announcementMessage]
        .filter(Boolean)
        .join(': ');
    case 'GROUP_DISCORD_SYNC_BLOCKED':
      return 'Discord synchronization needs attention. Open Group Discord settings to check permissions and retry.';
    case 'GROUP_ONBOARDING_REQUIRED':
      return 'Complete required Group onboarding to access member content.';
    case 'GROUP_MEMBER_BANNED':
      return 'You were banned from a Group';
    case 'GROUP_INVITE_ACCEPTED':
      return `${author} accepted your Group invitation`;
    case 'EVENT_INVITE_RECEIVED':
      return `${author} invited you to "${event}"`;
    case 'EVENT_INVITE_ACCEPTED':
      return `${author} accepted your invite to "${event}"`;
    case 'ADDON_CONFIG_RESET':
      return `An add-on in "${event}" has been updated. Your previous responses have been cleared — please resubmit.`;
    case 'ADDON_AUTOMATION':
      return `You have a notification from an add-on in "${event}"`;
    default:
      return 'You have a new notification';
  }
}

/**
 * Generate email HTML body for a notification
 */
function getNotificationEmailHtml(ctx: NotificationMessageContext): string {
  const siteUrl = process.env.SITE_URL || 'https://groupi.gg';
  const { eventTitle, notificationUrl } = ctx;
  const message = getNotificationMessage(ctx);
  const viewUrl = notificationUrl || siteUrl;

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="font-family: sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h1 style="color: #2563eb;">${eventTitle || 'Groupi'}</h1>
        <p style="font-size: 16px;">${message}</p>
        <div style="margin: 30px 0;">
          <a href="${viewUrl}" style="background-color: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block;">
            View on Groupi
          </a>
        </div>
        <p style="color: #999; font-size: 12px; margin-top: 40px;">
          You received this email because you have email notifications enabled on Groupi.
          <br/>
          <a href="${siteUrl}/settings/notifications" style="color: #666;">Manage notification preferences</a>
        </p>
      </body>
    </html>
  `;
}

/**
 * Build notification URL based on notification type and IDs
 */
function buildNotificationUrl(
  type: NotificationType,
  eventId?: string,
  postId?: string,
  groupId?: string
): string {
  const siteUrl = process.env.SITE_URL || 'https://groupi.gg';

  if (groupId && postId) return `${siteUrl}/groups/${groupId}/posts/${postId}`;
  if (eventId && type === 'EVENT_APPLICATION_RECEIVED')
    return `${siteUrl}/event/${eventId}/settings/applications`;
  if (
    eventId &&
    (type === 'EVENT_APPLICATION_APPROVED' ||
      type === 'EVENT_APPLICATION_DECLINED')
  )
    return `${siteUrl}/event/${eventId}/apply`;

  // Friend-related notifications link to the friends page
  if (
    type === 'FRIEND_REQUEST_RECEIVED' ||
    type === 'FRIEND_REQUEST_ACCEPTED'
  ) {
    return `${siteUrl}/friends`;
  }

  // Event invite received links to the invited tab on events page
  if (type === 'EVENT_INVITE_RECEIVED') {
    return `${siteUrl}/events?tab=invited`;
  }

  // Event invite accepted links to the event
  if (type === 'EVENT_INVITE_ACCEPTED' && eventId) {
    return `${siteUrl}/event/${eventId}`;
  }

  // Post-related notifications link to the post
  if (
    postId &&
    eventId &&
    ['NEW_POST', 'NEW_REPLY', 'USER_MENTIONED'].includes(type)
  ) {
    return `${siteUrl}/event/${eventId}/post/${postId}`;
  }

  // Event-related notifications link to the event
  if (eventId) {
    return `${siteUrl}/event/${eventId}`;
  }

  return siteUrl;
}

/**
 * Collect email data for a notification (to be sent via action)
 */
export async function collectEmailData(
  ctx: MutationCtx,
  data: {
    personId: Id<'persons'>;
    type: NotificationType;
    authorId?: Id<'persons'>;
    groupId?: Id<'groups'>;
    groupInviteId?: Id<'groupInvites'>;
    groupApplicationId?: Id<'groupApplications'>;
    eventId?: Id<'events'>;
    postId?: Id<'posts'>;
    rsvp?: RsvpStatus;
  },
  preFetchedCtx?: PreFetchedMessageContext
): Promise<Array<{ to: string; subject: string; html: string }>> {
  if (data.groupId && data.postId && !preFetchedCtx)
    preFetchedCtx = await fetchMessageContext(ctx, data);
  const rawSubjectContext =
    data.groupId && data.postId && preFetchedCtx
      ? { ...preFetchedCtx, type: data.type }
      : undefined;
  if (data.groupId && data.postId && preFetchedCtx) {
    const escape = (text: string | undefined) =>
      text
        ?.replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    preFetchedCtx = {
      ...preFetchedCtx,
      eventTitle: escape(preFetchedCtx.eventTitle),
      groupTitle: escape(preFetchedCtx.groupTitle),
      postTitle: escape(preFetchedCtx.postTitle),
      authorName: escape(preFetchedCtx.authorName),
    };
  }
  const emails = await getEnabledEmailsForNotification(
    ctx,
    data.personId,
    data.type
  );

  if (emails.length === 0) {
    return [];
  }

  let messageContext: NotificationMessageContext;

  if (preFetchedCtx) {
    messageContext = {
      type: data.type,
      groupEventRemovalNotice: preFetchedCtx.groupEventRemovalNotice,
      groupTitle: preFetchedCtx.groupTitle,
      announcementTitle: preFetchedCtx.announcementTitle,
      announcementMessage: preFetchedCtx.announcementMessage,
      eventTitle: preFetchedCtx.eventTitle,
      authorName: preFetchedCtx.authorName,
      postTitle: preFetchedCtx.postTitle,
      rsvp: data.rsvp,
      notificationUrl: preFetchedCtx.notificationUrl,
    };
  } else {
    let eventTitle: string | undefined;
    if (data.eventId) {
      const event = await ctx.db.get(data.eventId);
      eventTitle = event?.title;
    }

    let postTitle: string | undefined;
    if (data.postId) {
      const post = await ctx.db.get(data.postId);
      postTitle = post?.title;
    }

    let authorName: string | undefined;
    if (data.authorId) {
      const authorPerson = await ctx.db.get(data.authorId);
      if (authorPerson) {
        const authorUser = await authComponent.getAnyUserById(
          ctx,
          authorPerson.userId as AuthUserId
        );
        authorName =
          authorUser?.name ||
          (data.groupId ? authorUser?.username : authorUser?.email) ||
          undefined;
      }
    }

    const notificationUrl = buildNotificationUrl(
      data.type,
      data.eventId as string | undefined,
      data.postId as string | undefined
    );

    messageContext = {
      type: data.type,
      eventTitle,
      authorName,
      postTitle,
      rsvp: data.rsvp,
      notificationUrl,
    };
  }

  const subject = getNotificationEmailSubject(
    rawSubjectContext ?? messageContext
  );
  const html = getNotificationEmailHtml(messageContext);

  return emails.map(email => ({
    to: email,
    subject,
    html,
  }));
}

type WebhookFormat = 'DISCORD' | 'SLACK' | 'TEAMS' | 'GENERIC' | 'CUSTOM';

interface WebhookMethod {
  url: string;
  format: WebhookFormat;
  headers?: Record<string, string>;
  customTemplate?: string;
}

/**
 * Get enabled webhook methods for a person and notification type
 */
async function getEnabledWebhooksForNotification(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  notificationType: NotificationType
): Promise<WebhookMethod[]> {
  const settings = await ctx.db
    .query('personSettings')
    .withIndex('by_person', q => q.eq('personId', personId))
    .first();

  if (!settings) {
    return [];
  }

  const methods = await ctx.db
    .query('notificationMethods')
    .withIndex('by_settings', q => q.eq('settingsId', settings._id))
    .collect();

  const webhookMethods = methods.filter(m => m.type === 'WEBHOOK' && m.enabled);

  if (webhookMethods.length === 0) {
    return [];
  }

  const enabledWebhooks: WebhookMethod[] = [];

  for (const method of webhookMethods) {
    const typeSetting = await ctx.db
      .query('notificationSettings')
      .withIndex('by_type_method', q =>
        q.eq('notificationType', notificationType).eq('methodId', method._id)
      )
      .first();

    const isEnabled = typeSetting ? typeSetting.enabled : true;

    if (isEnabled) {
      enabledWebhooks.push({
        url: method.value,
        format: (method.webhookFormat as WebhookFormat) || 'GENERIC',
        headers: method.webhookHeaders as Record<string, string> | undefined,
        customTemplate: method.customTemplate,
      });
    }
  }

  return enabledWebhooks;
}

/**
 * Format webhook payload based on webhook format
 */
function formatWebhookPayload(
  format: WebhookFormat,
  ctx: NotificationMessageContext,
  customTemplate?: string
): object {
  const siteUrl = process.env.SITE_URL || 'https://groupi.gg';
  const markdownMessage = getNotificationMessageMarkdown(ctx);
  const plainMessage = getNotificationMessagePlain(ctx);
  const url = ctx.notificationUrl || siteUrl;

  switch (format) {
    case 'DISCORD':
      return {
        embeds: [
          {
            title: ctx.eventTitle || 'Groupi Notification',
            description: `${markdownMessage}\n\n[View on Groupi](${url})`,
            url: url,
            color: 0x2563eb, // Blue color
            footer: {
              text: 'Groupi',
            },
            timestamp: new Date().toISOString(),
          },
        ],
      };

    case 'SLACK':
      return {
        blocks: [
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `*${ctx.eventTitle || 'Groupi'}*\n${markdownMessage}`,
            },
          },
          {
            type: 'actions',
            elements: [
              {
                type: 'button',
                text: {
                  type: 'plain_text',
                  text: 'View on Groupi',
                },
                url: url,
              },
            ],
          },
        ],
      };

    case 'TEAMS':
      return {
        '@type': 'MessageCard',
        '@context': 'http://schema.org/extensions',
        themeColor: '2563eb',
        summary: plainMessage,
        sections: [
          {
            activityTitle: ctx.eventTitle || 'Groupi Notification',
            text: plainMessage,
          },
        ],
        potentialAction: [
          {
            '@type': 'OpenUri',
            name: 'View on Groupi',
            targets: [{ os: 'default', uri: url }],
          },
        ],
      };

    case 'CUSTOM':
      if (customTemplate) {
        try {
          // Simple template replacement - uses plain message by default
          // Custom templates can use {{markdownMessage}} for markdown formatting
          let payload = customTemplate;
          payload = payload.replace(/\{\{type\}\}/g, ctx.type);
          payload = payload.replace(/\{\{message\}\}/g, plainMessage);
          payload = payload.replace(
            /\{\{markdownMessage\}\}/g,
            markdownMessage
          );
          payload = payload.replace(
            /\{\{eventTitle\}\}/g,
            ctx.eventTitle || ''
          );
          payload = payload.replace(
            /\{\{authorName\}\}/g,
            ctx.authorName || ''
          );
          payload = payload.replace(/\{\{postTitle\}\}/g, ctx.postTitle || '');
          payload = payload.replace(/\{\{url\}\}/g, url);
          payload = payload.replace(
            /\{\{timestamp\}\}/g,
            new Date().toISOString()
          );
          return JSON.parse(payload);
        } catch {
          console.error('Failed to parse custom webhook template');
        }
      }
    // Fall through to GENERIC if custom template fails

    case 'GENERIC':
    default:
      return {
        type: ctx.type,
        message: plainMessage,
        eventTitle: ctx.eventTitle,
        postTitle: ctx.postTitle,
        authorName: ctx.authorName,
        url: url,
        timestamp: new Date().toISOString(),
        source: 'groupi',
      };
  }
}

/**
 * Collect webhook data for a notification (to be sent via action)
 */
export async function collectWebhookData(
  ctx: MutationCtx,
  data: {
    personId: Id<'persons'>;
    type: NotificationType;
    authorId?: Id<'persons'>;
    groupId?: Id<'groups'>;
    groupInviteId?: Id<'groupInvites'>;
    groupApplicationId?: Id<'groupApplications'>;
    eventId?: Id<'events'>;
    postId?: Id<'posts'>;
    rsvp?: RsvpStatus;
  },
  preFetchedCtx?: PreFetchedMessageContext
): Promise<
  Array<{
    url: string;
    payload: string;
    headers?: Record<string, string>;
  }>
> {
  if (data.groupId && data.postId && !preFetchedCtx)
    preFetchedCtx = await fetchMessageContext(ctx, data);
  const webhooks = await getEnabledWebhooksForNotification(
    ctx,
    data.personId,
    data.type
  );

  if (webhooks.length === 0) {
    return [];
  }

  let messageContext: NotificationMessageContext;

  if (preFetchedCtx) {
    messageContext = {
      type: data.type,
      groupEventRemovalNotice: preFetchedCtx.groupEventRemovalNotice,
      groupTitle: preFetchedCtx.groupTitle,
      announcementTitle: preFetchedCtx.announcementTitle,
      announcementMessage: preFetchedCtx.announcementMessage,
      eventTitle: preFetchedCtx.eventTitle,
      authorName: preFetchedCtx.authorName,
      postTitle: preFetchedCtx.postTitle,
      rsvp: data.rsvp,
      notificationUrl: preFetchedCtx.notificationUrl,
    };
  } else {
    let eventTitle: string | undefined;
    if (data.eventId) {
      const event = await ctx.db.get(data.eventId);
      eventTitle = event?.title;
    }

    let postTitle: string | undefined;
    if (data.postId) {
      const post = await ctx.db.get(data.postId);
      postTitle = post?.title;
    }

    let authorName: string | undefined;
    if (data.authorId) {
      const authorPerson = await ctx.db.get(data.authorId);
      if (authorPerson) {
        const authorUser = await authComponent.getAnyUserById(
          ctx,
          authorPerson.userId as AuthUserId
        );
        authorName =
          authorUser?.name ||
          (data.groupId ? authorUser?.username : authorUser?.email) ||
          undefined;
      }
    }

    const notificationUrl = buildNotificationUrl(
      data.type,
      data.eventId as string | undefined,
      data.postId as string | undefined
    );

    messageContext = {
      type: data.type,
      eventTitle,
      authorName,
      postTitle,
      rsvp: data.rsvp,
      notificationUrl,
    };
  }

  return webhooks.map(webhook => {
    const payload = formatWebhookPayload(
      webhook.format,
      messageContext,
      webhook.customTemplate
    );

    return {
      url: webhook.url,
      payload: JSON.stringify(payload),
      headers: webhook.headers,
    };
  });
}

export type PushNotificationRequest = {
  deliveryId: Id<'pushDeliveries'>;
};

function getPushDestination(
  type: NotificationType,
  eventId?: Id<'events'>,
  postId?: Id<'posts'>,
  groupId?: Id<'groups'>
): {
  groupId?: Id<'groups'>;
  destination:
    | 'notifications'
    | 'invites'
    | 'friends'
    | 'event'
    | 'post'
    | 'groupPost'
    | 'group'
    | 'groupApplication'
    | 'groupApplications'
    | 'eventApplications'
    | 'eventApplication';
  eventId?: Id<'events'>;
  postId?: Id<'posts'>;
} {
  if (groupId && postId) return { destination: 'groupPost', groupId, postId };
  if (eventId && type === 'EVENT_APPLICATION_RECEIVED')
    return { destination: 'eventApplications', eventId };
  if (
    eventId &&
    (type === 'EVENT_APPLICATION_APPROVED' ||
      type === 'EVENT_APPLICATION_DECLINED')
  )
    return { destination: 'eventApplication', eventId };
  if (
    type === 'FRIEND_REQUEST_RECEIVED' ||
    type === 'FRIEND_REQUEST_ACCEPTED'
  ) {
    return { destination: 'friends' };
  }
  if (groupId && type === 'GROUP_APPLICATION_RECEIVED')
    return { destination: 'groupApplications', groupId };
  if (groupId && type === 'GROUP_APPLICATION_DECLINED')
    return { destination: 'groupApplication', groupId };
  if (groupId && type.startsWith('GROUP_'))
    return { destination: 'group', groupId };
  if (type === 'EVENT_INVITE_RECEIVED') {
    return { destination: 'invites' };
  }
  if (
    eventId &&
    postId &&
    (type === 'NEW_POST' || type === 'NEW_REPLY' || type === 'USER_MENTIONED')
  ) {
    return { destination: 'post', eventId, postId };
  }
  if (eventId) {
    return { destination: 'event', eventId };
  }
  return { destination: 'notifications' };
}

async function resolveNotificationMessageContext(
  ctx: MutationCtx,
  data: {
    type: NotificationType;
    authorId?: Id<'persons'>;
    groupId?: Id<'groups'>;
    groupInviteId?: Id<'groupInvites'>;
    groupApplicationId?: Id<'groupApplications'>;
    eventId?: Id<'events'>;
    postId?: Id<'posts'>;
    rsvp?: RsvpStatus;
  },
  preFetchedCtx?: PreFetchedMessageContext
): Promise<NotificationMessageContext> {
  if (preFetchedCtx) {
    return {
      type: data.type,
      groupEventRemovalNotice: preFetchedCtx.groupEventRemovalNotice,
      groupTitle: preFetchedCtx.groupTitle,
      announcementTitle: preFetchedCtx.announcementTitle,
      announcementMessage: preFetchedCtx.announcementMessage,
      eventTitle: preFetchedCtx.eventTitle,
      authorName: preFetchedCtx.authorName,
      postTitle: preFetchedCtx.postTitle,
      rsvp: data.rsvp,
      notificationUrl: preFetchedCtx.notificationUrl,
    };
  }

  const [event, post, authorPerson, group] = await Promise.all([
    data.eventId ? ctx.db.get(data.eventId) : undefined,
    data.postId ? ctx.db.get(data.postId) : undefined,
    data.authorId ? ctx.db.get(data.authorId) : undefined,
    data.groupId ? ctx.db.get(data.groupId) : undefined,
  ]);

  let authorName: string | undefined;
  if (authorPerson) {
    try {
      const authorUser = await authComponent.getAnyUserById(
        ctx,
        authorPerson.userId as AuthUserId
      );
      authorName =
        authorUser?.name ||
        (data.groupId ? authorUser?.username : authorUser?.email) ||
        undefined;
    } catch {
      // The Better Auth component is intentionally absent in convex-test.
    }
  }

  return {
    type: data.type,
    eventTitle: event?.title ?? group?.name,
    groupTitle: group?.name,
    postTitle: post?.title,
    authorName,
    rsvp: data.rsvp,
    notificationUrl: buildNotificationUrl(
      data.type,
      data.eventId as string | undefined,
      data.postId as string | undefined,
      data.groupId as string | undefined
    ),
  };
}

/**
 * Collect push requests and create durable pending delivery records. This is
 * exported for focused tests; callers should normally use createNotification.
 */
export async function collectPushData(
  ctx: MutationCtx,
  notificationId: Id<'notifications'>,
  data: {
    personId: Id<'persons'>;
    type: NotificationType;
    authorId?: Id<'persons'>;
    groupId?: Id<'groups'>;
    groupInviteId?: Id<'groupInvites'>;
    groupApplicationId?: Id<'groupApplications'>;
    eventId?: Id<'events'>;
    postId?: Id<'posts'>;
    rsvp?: RsvpStatus;
  },
  preFetchedCtx?: PreFetchedMessageContext
): Promise<PushNotificationRequest[]> {
  const settings = await ctx.db
    .query('personSettings')
    .withIndex('by_person', q => q.eq('personId', data.personId))
    .first();
  if (!settings) return [];

  const methods = await ctx.db
    .query('notificationMethods')
    .withIndex('by_settings', q => q.eq('settingsId', settings._id))
    .collect();
  const enabledMethods = methods.filter(
    method => method.type === 'PUSH' && method.enabled
  );
  if (enabledMethods.length === 0) return [];

  let enabledForType = false;
  for (const method of enabledMethods) {
    const typeSetting = await ctx.db
      .query('notificationSettings')
      .withIndex('by_type_method', q =>
        q.eq('notificationType', data.type).eq('methodId', method._id)
      )
      .first();
    if (typeSetting?.enabled ?? true) {
      enabledForType = true;
      break;
    }
  }
  if (!enabledForType) return [];

  const tokens = await ctx.db
    .query('pushTokens')
    .withIndex('by_person_and_active', q =>
      q.eq('personId', data.personId).eq('active', true)
    )
    .take(MAX_ACTIVE_PUSH_DEVICES);
  if (tokens.length === 0) return [];

  const messageContext = await resolveNotificationMessageContext(
    ctx,
    data,
    preFetchedCtx
  );
  const title = getNotificationEmailSubject(messageContext).slice(0, 120);
  const body = getNotificationMessagePlain(messageContext).slice(0, 1_000);
  const destination = getPushDestination(
    data.type,
    data.eventId,
    data.postId,
    data.groupId
  );
  const now = Date.now();

  return await Promise.all(
    tokens.map(async token => {
      const deliveryId = await ctx.db.insert('pushDeliveries', {
        notificationId,
        pushTokenId: token._id,
        title,
        body,
        ...destination,
        status: 'PENDING',
        attempts: 0,
        receiptCheckAttempts: 0,
        createdAt: now,
        updatedAt: now,
      });

      return {
        deliveryId,
      };
    })
  );
}

/**
 * Create a notification for a single recipient
 * Also schedules email and webhook notifications via action if the user has them enabled
 * Note: DND status is checked at the calling site (notifyEventMembers, notifyPerson, etc.)
 * to allow counting skipped notifications. This function always creates the notification.
 */
export async function createNotification(
  ctx: MutationCtx,
  data: {
    personId: Id<'persons'>;
    type: NotificationType;
    authorId?: Id<'persons'>;
    groupId?: Id<'groups'>;
    groupInviteId?: Id<'groupInvites'>;
    groupApplicationId?: Id<'groupApplications'>;
    eventId?: Id<'events'>;
    postId?: Id<'posts'>;
    eventRemovalNotice?: boolean;
    datetime?: number;
    rsvp?: RsvpStatus;
  },
  preFetched?: {
    isDnd?: boolean;
    messageContext?: PreFetchedMessageContext;
    discordDateRescheduled?: boolean;
  }
) {
  const isInDnd =
    preFetched?.isDnd ?? (await isPersonInDndMode(ctx, data.personId));

  const notificationId = await ctx.db.insert('notifications', {
    personId: data.personId,
    type: data.type,
    authorId: data.authorId,
    groupId: data.groupId,
    groupInviteId: data.groupInviteId,
    groupApplicationId: data.groupApplicationId,
    eventId: data.eventId,
    postId: data.postId,
    datetime: data.datetime,
    eventRemovalNotice: data.eventRemovalNotice,
    rsvp: data.rsvp,
    read: false,
    updatedAt: Date.now(),
  });

  if (isInDnd) {
    return notificationId;
  }

  const groupEventRemovalNotice =
    data.eventRemovalNotice && data.eventId
      ? isGroupEventRemovalNotice(data, await ctx.db.get(data.eventId))
      : false;
  const messageContext = groupEventRemovalNotice
    ? {
        groupEventRemovalNotice: true,
        notificationUrl: `${process.env.SITE_URL || 'https://groupi.gg'}/notifications`,
      }
    : preFetched?.messageContext;

  const notificationRecipient = { personId: data.personId, type: data.type };
  const notificationData = groupEventRemovalNotice
    ? notificationRecipient
    : {
        ...notificationRecipient,
        authorId: data.authorId,
        groupId: data.groupId,
        groupInviteId: data.groupInviteId,
        groupApplicationId: data.groupApplicationId,
        eventId: data.eventId,
        postId: data.postId,
        rsvp: data.rsvp,
      };

  if (data.type === 'GROUP_ONBOARDING_REQUIRED' && data.groupId) {
    await ctx.db.insert('groupOnboardingDispatches', {
      groupId: data.groupId,
      personId: data.personId,
      notificationId,
    });
    await ctx.scheduler.runAfter(
      0,
      makeFunctionReference<
        'action',
        { notificationId: Id<'notifications'> },
        null
      >('groupQuestionnaires/actions:sendExternal'),
      { notificationId }
    );
    const pushes = await collectPushData(
      ctx,
      notificationId,
      notificationData,
      messageContext
    );
    if (pushes.length)
      await ctx.scheduler.runAfter(
        0,
        makeFunctionReference<
          'action',
          { deliveryIds: Id<'pushDeliveries'>[] },
          { sent: number; failed: number; retrying: number }
        >('pushNotifications/actions:sendPushNotifications'),
        { deliveryIds: pushes.map(push => push.deliveryId) }
      );
    return notificationId;
  }
  if (data.groupId && data.postId) {
    await ctx.scheduler.runAfter(
      0,
      makeFunctionReference<
        'action',
        { notificationId: Id<'notifications'> },
        null
      >('notifications/actions:sendDiscussionNotification'),
      { notificationId }
    );
    return notificationId;
  }
  const decisionEmail =
    data.type === 'GROUP_APPLICATION_APPROVED' ||
    data.type === 'GROUP_APPLICATION_DECLINED';
  const [emails, webhooks, pushes] = await Promise.all([
    decisionEmail
      ? Promise.resolve([])
      : collectEmailData(ctx, notificationData, messageContext),
    collectWebhookData(ctx, notificationData, messageContext),
    collectPushData(ctx, notificationId, notificationData, messageContext),
    scheduleDiscordDm(
      ctx,
      notificationId,
      notificationData,
      preFetched?.discordDateRescheduled
    ),
  ]);

  if (emails.length > 0 || webhooks.length > 0) {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore - Type instantiation is excessively deep (TS2589) - varies by environment
    const sendAction = internal.notifications.actions.sendExternalNotifications;
    await ctx.scheduler.runAfter(0, sendAction, {
      emails,
      webhooks,
      ...(data.eventId ? { notificationId } : {}),
      ...(groupEventRemovalNotice ? { contextFreeRemovalNotice: true } : {}),
    });
  }

  if (pushes.length > 0) {
    const sendPushAction = makeFunctionReference<
      'action',
      { deliveryIds: Id<'pushDeliveries'>[] },
      { sent: number; failed: number; retrying: number }
    >('pushNotifications/actions:sendPushNotifications');
    await ctx.scheduler.runAfter(0, sendPushAction, {
      deliveryIds: pushes.map(push => push.deliveryId),
    });
  }

  return notificationId;
}

/** Group post access is rechecked at dispatch and projection, never inferred from stale notifications. */
export async function canReadGroupDiscussion(
  ctx: MutationCtx | QueryCtx,
  data: {
    groupId?: Id<'groups'>;
    postId?: Id<'posts'>;
    personId: Id<'persons'>;
    authorId?: Id<'persons'>;
  }
) {
  if (!data.groupId || !data.postId) return false;
  const post = await ctx.db.get(data.postId);
  return (
    !!post &&
    post.groupId === data.groupId &&
    !post.eventId &&
    (await canAccessGroupMemberContent(ctx, data.groupId, data.personId)) &&
    !(
      data.authorId && (await checkIsBlocked(ctx, data.authorId, data.personId))
    )
  );
}
export async function canDeliverGroupDiscussion(
  ctx: MutationCtx | QueryCtx,
  data: {
    groupId?: Id<'groups'>;
    postId?: Id<'posts'>;
    personId: Id<'persons'>;
    authorId?: Id<'persons'>;
  }
) {
  return (
    (await canReadGroupDiscussion(ctx, data)) &&
    !(await isPersonInDndMode(ctx, data.personId)) &&
    !(await shouldSkipNotificationDueToMute(
      ctx,
      data.personId,
      undefined,
      data.postId
    ))
  );
}
async function notifyGroupDiscussionRecipients(
  ctx: MutationCtx,
  data: {
    groupId: Id<'groups'>;
    postId: Id<'posts'>;
    authorId?: Id<'persons'>;
    type: NotificationType;
  },
  recipients: Id<'persons'>[],
  skipPresent = false
) {
  const sent: Id<'notifications'>[] = [];
  let skippedMuted = 0,
    skippedPresent = 0;
  const context = await fetchMessageContext(ctx, data);
  for (const personId of new Set(recipients)) {
    if (personId === data.authorId) continue;
    if (
      !(await canReadGroupDiscussion(ctx, { ...data, personId })) ||
      (await shouldSkipNotificationDueToMute(
        ctx,
        personId,
        undefined,
        data.postId
      ))
    ) {
      skippedMuted++;
      continue;
    }
    if (
      skipPresent &&
      (await isUserPresentInPost(ctx, data.postId, personId))
    ) {
      skippedPresent++;
      continue;
    }
    sent.push(
      await createNotification(
        ctx,
        { ...data, personId },
        { messageContext: context }
      )
    );
  }
  return { sent, skippedMuted, skippedPresent };
}
/** Canonical parent adapter; existing Event callers and notification contracts stay unchanged. */
export async function notifyDiscussionMembers(
  ctx: MutationCtx,
  data: {
    eventId?: Id<'events'>;
    groupId?: Id<'groups'>;
    type: 'NEW_POST';
    authorId?: Id<'persons'>;
    postId: Id<'posts'>;
  }
) {
  if (data.eventId)
    return notifyEventMembers(ctx, { ...data, eventId: data.eventId });
  if (!data.groupId) return { sent: [], skippedMuted: 0 };
  return notifyGroupDiscussionMembersPage(
    ctx,
    { ...data, groupId: data.groupId },
    null
  );
}
/** Bound Group fanout so persistent communities do not exceed one transaction's read/write budget. */
export async function notifyGroupDiscussionMembersPage(
  ctx: MutationCtx,
  data: {
    groupId: Id<'groups'>;
    postId: Id<'posts'>;
    authorId?: Id<'persons'>;
    type: 'NEW_POST';
  },
  cursor: string | null
) {
  const post = await ctx.db.get(data.postId);
  if (!post || post.groupId !== data.groupId || post.eventId)
    return { sent: [], skippedMuted: 0 };
  const memberships = await ctx.db
    .query('groupMemberships')
    .withIndex('by_groupId', q => q.eq('groupId', data.groupId))
    .paginate({ numItems: 50, cursor });
  const result = await notifyGroupDiscussionRecipients(
    ctx,
    data,
    memberships.page.map(m => m.personId)
  );
  if (!memberships.isDone)
    await ctx.scheduler.runAfter(
      0,
      makeFunctionReference<'mutation', typeof data & { cursor: string }, null>(
        'notifications/discussionDispatch:fanout'
      ),
      { ...data, cursor: memberships.continueCursor }
    );
  return result;
}

/** Existing Event fanout adapter preserves its native/API behavior. */
export async function notifyEventMembers(
  ctx: MutationCtx,
  data: {
    eventId: Id<'events'>;
    type: NotificationType;
    authorId?: Id<'persons'>;
    postId?: Id<'posts'>;
    datetime?: number;
    rsvp?: RsvpStatus;
    rsvpFromMembership?: boolean;
    discordDateRescheduled?: boolean;
    excludePersonIds?: Id<'persons'>[];
  }
): Promise<{ sent: Id<'notifications'>[]; skippedMuted: number }> {
  const event = await ctx.db.get(data.eventId);
  const memberships =
    event?.category === 'GROUP'
      ? await getEffectiveEventMemberships(ctx, event)
      : await ctx.db
          .query('memberships')
          .withIndex('by_event', q => q.eq('eventId', data.eventId))
          .collect();

  const excludeIds = new Set([
    ...(data.authorId ? [data.authorId as string] : []),
    ...(data.excludePersonIds || []).map(id => id as string),
  ]);

  const relevantMembers = memberships.filter(
    m => !excludeIds.has(m.personId as string)
  );

  if (relevantMembers.length === 0) {
    return { sent: [], skippedMuted: 0 };
  }

  const [mutedEventPersonIds, mutedPostPersonIds, dndStatusMap, messageCtx] =
    await Promise.all([
      batchGetMutedEventPersonIds(ctx, data.eventId),
      data.postId
        ? batchGetMutedPostPersonIds(ctx, data.postId)
        : Promise.resolve(new Set<string>()),
      batchGetPersonDndStatus(
        ctx,
        relevantMembers.map(m => m.personId)
      ),
      fetchMessageContext(ctx, {
        type: data.type,
        authorId: data.authorId,
        eventId: data.eventId,
        postId: data.postId,
        rsvp: data.rsvp,
      }),
    ]);

  const notificationIds: Id<'notifications'>[] = [];
  let skippedMuted = 0;

  for (const membership of relevantMembers) {
    const pid = membership.personId as string;

    if (mutedPostPersonIds.has(pid) || mutedEventPersonIds.has(pid)) {
      skippedMuted++;
      continue;
    }

    const isDnd = dndStatusMap.get(pid) ?? false;

    const id = await createNotification(
      ctx,
      {
        personId: membership.personId,
        type: data.type,
        authorId: data.authorId,
        eventId: data.eventId,
        postId: data.postId,
        datetime: data.datetime,
        rsvp: data.rsvpFromMembership ? membership.rsvpStatus : data.rsvp,
      },
      {
        isDnd,
        messageContext: messageCtx,
        discordDateRescheduled: data.discordDateRescheduled,
      }
    );
    notificationIds.push(id);
  }

  return { sent: notificationIds, skippedMuted };
}

/**
 * Create notifications for organizers and moderators of an event
 * Respects mute settings - skips users who have muted the event
 */
export async function notifyEventModerators(
  ctx: MutationCtx,
  data: {
    eventId: Id<'events'>;
    type: NotificationType;
    authorId: Id<'persons'>;
    postId?: Id<'posts'>;
    datetime?: number;
    rsvp?: RsvpStatus;
  }
): Promise<{ sent: Id<'notifications'>[]; skippedMuted: number }> {
  const event = await ctx.db.get(data.eventId);
  const memberships =
    event?.category === 'GROUP'
      ? await getEffectiveEventMemberships(ctx, event)
      : await ctx.db
          .query('memberships')
          .withIndex('by_event', q => q.eq('eventId', data.eventId))
          .collect();

  const moderators = memberships.filter(
    m =>
      (m.role === 'ORGANIZER' || m.role === 'MODERATOR') &&
      m.personId !== data.authorId
  );

  if (moderators.length === 0) {
    return { sent: [], skippedMuted: 0 };
  }

  const [mutedEventPersonIds, mutedPostPersonIds, dndStatusMap, messageCtx] =
    await Promise.all([
      batchGetMutedEventPersonIds(ctx, data.eventId),
      data.postId
        ? batchGetMutedPostPersonIds(ctx, data.postId)
        : Promise.resolve(new Set<string>()),
      batchGetPersonDndStatus(
        ctx,
        moderators.map(m => m.personId)
      ),
      fetchMessageContext(ctx, {
        type: data.type,
        authorId: data.authorId,
        eventId: data.eventId,
        postId: data.postId,
        rsvp: data.rsvp,
      }),
    ]);

  const notificationIds: Id<'notifications'>[] = [];
  let skippedMuted = 0;

  for (const membership of moderators) {
    const pid = membership.personId as string;

    if (mutedPostPersonIds.has(pid) || mutedEventPersonIds.has(pid)) {
      skippedMuted++;
      continue;
    }

    const isDnd = dndStatusMap.get(pid) ?? false;

    const id = await createNotification(
      ctx,
      {
        personId: membership.personId,
        type: data.type,
        authorId: data.authorId,
        eventId: data.eventId,
        postId: data.postId,
        datetime: data.datetime,
        rsvp: data.rsvp,
      },
      { isDnd, messageContext: messageCtx }
    );
    notificationIds.push(id);
  }

  return { sent: notificationIds, skippedMuted };
}

/**
 * Create a notification for a single person
 * Respects mute settings - returns null if user has muted the event/post
 */
export async function notifyPerson(
  ctx: MutationCtx,
  data: {
    personId: Id<'persons'>;
    type: NotificationType;
    authorId?: Id<'persons'>;
    groupId?: Id<'groups'>;
    groupInviteId?: Id<'groupInvites'>;
    groupApplicationId?: Id<'groupApplications'>;
    eventId?: Id<'events'>;
    postId?: Id<'posts'>;
    eventRemovalNotice?: boolean;
    datetime?: number;
    rsvp?: RsvpStatus;
  }
): Promise<{
  notificationId: Id<'notifications'> | null;
  skippedMuted: boolean;
}> {
  // Don't notify someone about their own action
  if (data.authorId && data.personId === data.authorId) {
    return { notificationId: null, skippedMuted: false };
  }

  if (data.groupId && data.postId && !(await canReadGroupDiscussion(ctx, data)))
    return { notificationId: null, skippedMuted: true };
  // Check if user has muted this event or post
  const shouldSkip = await shouldSkipNotificationDueToMute(
    ctx,
    data.personId,
    data.eventId,
    data.postId
  );

  if (shouldSkip) {
    return { notificationId: null, skippedMuted: true };
  }

  const notificationId = await createNotification(ctx, data);
  return { notificationId, skippedMuted: false };
}

/**
 * Check if a user is currently present in a post room
 * Used to skip notifications for users actively viewing the thread
 */
export async function isUserPresentInPost(
  ctx: MutationCtx,
  postId: Id<'posts'>,
  personId: Id<'persons'>
): Promise<boolean> {
  try {
    const roomId = `post:${postId}`;
    // Use internal API to call the presence listRoom query from mutation context
    const roomData = await ctx.runQuery(internal.presence.listRoom, {
      roomId,
      onlineOnly: true,
    });
    return roomData.some(user => user.userId === (personId as string));
  } catch {
    // If presence check fails, assume user is not present
    // This ensures notifications are sent even if presence is down
    return false;
  }
}

/**
 * Notify thread participants about a new reply, skipping users who are actively viewing
 * Respects mute settings - skips users who have muted the event or post
 *
 * @param ctx - Mutation context
 * @param data - Notification data including post and author info
 * @returns Object with counts of notifications sent, skipped due to presence, and skipped due to muting
 */
export async function notifyThreadParticipants(
  ctx: MutationCtx,
  data: {
    postId: Id<'posts'>;
    eventId?: Id<'events'>;
    groupId?: Id<'groups'>;
    postAuthorId?: Id<'persons'>;
    replyAuthorId: Id<'persons'>;
  }
): Promise<{ sent: number; skippedPresent: number; skippedMuted: number }> {
  if (data.groupId) {
    const replies = await ctx.db
      .query('replies')
      .withIndex('by_post', q => q.eq('postId', data.postId))
      .collect();
    const ids = new Set<Id<'persons'>>();
    if (data.postAuthorId) ids.add(data.postAuthorId);
    for (const reply of replies) {
      const id = ctx.db.normalizeId('persons', reply.authorId);
      if (id) ids.add(id);
    }
    const result = await notifyGroupDiscussionRecipients(
      ctx,
      {
        groupId: data.groupId,
        postId: data.postId,
        authorId: data.replyAuthorId,
        type: 'NEW_REPLY',
      },
      [...ids],
      true
    );
    return {
      sent: result.sent.length,
      skippedPresent: result.skippedPresent,
      skippedMuted: result.skippedMuted,
    };
  }
  const eventId = data.eventId;
  if (!eventId) return { sent: 0, skippedPresent: 0, skippedMuted: 0 };
  let sent = 0;
  let skippedPresent = 0;
  let skippedMuted = 0;

  let presentUserSet: Set<string>;
  try {
    const roomId = `post:${data.postId}`;
    const roomData = await ctx.runQuery(internal.presence.listRoom, {
      roomId,
      onlineOnly: true,
    });
    presentUserSet = new Set(roomData.map(user => user.userId));
  } catch {
    presentUserSet = new Set();
  }

  const existingReplies = await ctx.db
    .query('replies')
    .withIndex('by_post', q => q.eq('postId', data.postId))
    .collect();

  // Collect all unique participant IDs to notify
  const participantIds = new Set<string>();
  if (data.postAuthorId && data.postAuthorId !== data.replyAuthorId) {
    participantIds.add(data.postAuthorId as string);
  }
  for (const reply of existingReplies) {
    const humanReplyAuthorId = ctx.db.normalizeId('persons', reply.authorId);
    if (humanReplyAuthorId && humanReplyAuthorId !== data.replyAuthorId) {
      participantIds.add(humanReplyAuthorId);
    }
  }

  if (participantIds.size === 0) {
    return { sent: 0, skippedPresent: 0, skippedMuted: 0 };
  }

  const participantIdArray = [...participantIds].map(id => id as Id<'persons'>);

  const [mutedEventPersonIds, mutedPostPersonIds, dndStatusMap, messageCtx] =
    await Promise.all([
      batchGetMutedEventPersonIds(ctx, eventId),
      batchGetMutedPostPersonIds(ctx, data.postId),
      batchGetPersonDndStatus(ctx, participantIdArray),
      fetchMessageContext(ctx, {
        type: 'NEW_REPLY',
        authorId: data.replyAuthorId,
        eventId: eventId,
        postId: data.postId,
      }),
    ]);

  const isGroupEvent = (await ctx.db.get(eventId))?.category === 'GROUP';
  for (const pidStr of participantIds) {
    if (
      isGroupEvent &&
      !(await getEventMembershipForPerson(
        ctx,
        eventId,
        pidStr as Id<'persons'>
      ))
    )
      continue;
    if (presentUserSet.has(pidStr)) {
      skippedPresent++;
      continue;
    }

    if (mutedPostPersonIds.has(pidStr) || mutedEventPersonIds.has(pidStr)) {
      skippedMuted++;
      continue;
    }

    const isDnd = dndStatusMap.get(pidStr) ?? false;

    await createNotification(
      ctx,
      {
        personId: pidStr as Id<'persons'>,
        type: 'NEW_REPLY',
        authorId: data.replyAuthorId,
        eventId: eventId,
        postId: data.postId,
      },
      { isDnd, messageContext: messageCtx }
    );
    sent++;
  }

  return { sent, skippedPresent, skippedMuted };
}
