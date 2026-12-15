import type { Doc } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { getEventMembershipForPerson } from '../auth';
import { groupEventAccessForPerson } from '../groupEvents/access';

type NotificationAccess = Pick<
  Doc<'notifications'>,
  'personId' | 'eventId' | 'type' | 'postId' | 'eventRemovalNotice'
>;

/** Old inbox entries do not grant current Group Event access. */
export async function groupEventNotificationAccess(
  ctx: QueryCtx | MutationCtx,
  notification: NotificationAccess
) {
  const event = notification.eventId
    ? await ctx.db.get(notification.eventId)
    : null;
  if (event?.category !== 'GROUP') {
    return {
      event,
      canRead: true,
      canDeliver: !notification.eventId || !!event,
    };
  }
  const { personId } = notification;
  const access = await groupEventAccessForPerson(ctx, event, personId);
  const hasCurrentAccess =
    access?.isManager ||
    (access?.eligible &&
      Boolean(await getEventMembershipForPerson(ctx, event._id, personId)));
  const post = notification.postId
    ? await ctx.db.get(notification.postId)
    : null;
  const canRead =
    Boolean(hasCurrentAccess) &&
    (!notification.postId || post?.eventId === event._id);
  const removalNotice =
    notification.type === 'USER_LEFT' &&
    notification.eventRemovalNotice === true &&
    !notification.postId;
  return { event, canRead, canDeliver: canRead || removalNotice };
}
