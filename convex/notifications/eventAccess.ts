import type { Doc } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { getEventMembershipForPerson } from '../auth';
import { groupEventAccessForPerson } from '../groupEvents/access';

type NotificationAccess = Pick<
  Doc<'notifications'>,
  'personId' | 'eventId' | 'type' | 'postId' | 'eventRemovalNotice'
>;

export const groupEventRemovalMessage = 'You were removed from a Group Event';

export function isGroupEventRemovalNotice(
  notification: Pick<
    NotificationAccess,
    'type' | 'eventRemovalNotice' | 'postId'
  >,
  event: Doc<'events'> | null
) {
  return (
    event?.category === 'GROUP' &&
    notification.type === 'USER_LEFT' &&
    notification.eventRemovalNotice === true &&
    !notification.postId
  );
}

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
      removalNotice: false,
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
  const removalNotice = isGroupEventRemovalNotice(notification, event);
  const canRead =
    !removalNotice &&
    Boolean(hasCurrentAccess) &&
    (!notification.postId || post?.eventId === event._id);
  return {
    event,
    canRead,
    canDeliver: canRead || removalNotice,
    removalNotice,
  };
}
