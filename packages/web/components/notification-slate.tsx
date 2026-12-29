import { cn, formatDate } from '@/lib/utils';
import { Doc } from '@/convex/_generated/dataModel';
import Link from 'next/link';
import { Icons } from '@/components/icons';
import { useNotificationCloseStore } from '@/stores/notification-close-store';
import { useFriendsDialogStore } from '@/stores/friends-dialog-store';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { useActionMenu } from '@/hooks/use-action-menu';
import { ActionMenu } from '@/components/ui/action-menu';
import { ActionMenuButton } from '@/components/ui/action-menu-button';
import {
  useMarkNotificationAsRead,
  useMarkNotificationAsUnread,
  useDeleteNotification,
} from '@/hooks/convex/use-notifications';

// Extended notification type with joined event/post/author data
interface EnrichedNotification extends Doc<'notifications'> {
  id: string; // Alias for _id
  createdAt: number; // Alias for _creationTime
  event?: { id: string; title: string };
  post?: { id: string; title: string };
  author?: { user?: { name?: string; email?: string | null } };
  group?: { id: string; title: string } | null;
  groupAnnouncement?: { title: string; message: string } | null;
  groupInvite?: { id: string; status: string } | null;
  groupApplication?: {
    id: string;
    status: Doc<'groupApplications'>['status'];
  } | null;
}

export function NotificationSlate({
  notification,
}: {
  notification: EnrichedNotification;
}) {
  const { createdAt, type, read, event, post } = notification;
  const {
    sheetOpen,
    setSheetOpen,
    handleContextMenu,
    handleClick,
    handleMoreClick,
    isMobile,
  } = useActionMenu();

  const { setPopoverOpen, setSheetOpen: setNotificationSheetOpen } =
    useNotificationCloseStore();
  const openFriendsDialog = useFriendsDialogStore(state => state.openDialog);

  // Optimistic notification mutations
  const markAsRead = useMarkNotificationAsRead();
  const markAsUnread = useMarkNotificationAsUnread();
  const deleteNotification = useDeleteNotification();

  const closeMenus = () => {
    setPopoverOpen(false);
    setNotificationSheetOpen(false);
  };

  // Get optional action for notifications that should trigger UI instead of navigation
  const getNotificationAction = (): (() => void) | null => {
    switch (type) {
      case 'FRIEND_REQUEST_RECEIVED':
        return () => openFriendsDialog('requests');
      case 'FRIEND_REQUEST_ACCEPTED':
        return () => openFriendsDialog('friends');
      default:
        return null;
    }
  };

  const getNotificationLink = (): string => {
    if (type === 'GROUP_DISCORD_SYNC_BLOCKED')
      return notification.group
        ? `/groups/${notification.group.id}/settings/discord#group-discord-heading`
        : notification.groupId
          ? `/groups/${notification.groupId}`
          : '/events';
    if (type === 'GROUP_ONBOARDING_REQUIRED')
      return notification.group
        ? `/groups/${notification.group.id}/questionnaire`
        : '/events';
    // EVENT_INVITE_RECEIVED navigates to the invites tab, not a specific event
    if (type === 'GROUP_APPLICATION_RECEIVED')
      return notification.group
        ? `/groups/${notification.group.id}#group-applications`
        : '/events';
    if (type === 'GROUP_APPLICATION_APPROVED') {
      const groupId = notification.group?.id ?? notification.groupId;
      return groupId ? `/groups/${groupId}` : '/events';
    }
    if (type === 'GROUP_APPLICATION_DECLINED')
      return notification.group
        ? `/g/${notification.group.id}#group-applications`
        : '/events';
    if (
      type === 'GROUP_INVITE_RECEIVED' ||
      type === 'GROUP_INVITE_ACCEPTED' ||
      type === 'GROUP_MEMBER_REMOVED' ||
      type === 'GROUP_MEMBER_BANNED'
    )
      return notification.group ? `/g/${notification.group.id}` : '/events';
    if (type === 'GROUP_ANNOUNCEMENT')
      return notification.group
        ? `/groups/${notification.group.id}`
        : '/events';
    if (type === 'EVENT_INVITE_RECEIVED') return '/events?tab=invited';

    if (notification.group && post)
      return `/groups/${notification.group.id}/posts/${post.id}`;
    if (!event) return '/';

    const eventId = event.id;

    switch (type) {
      case 'EVENT_APPLICATION_RECEIVED':
        return `/event/${eventId}/settings/applications`;
      case 'EVENT_APPLICATION_APPROVED':
      case 'EVENT_APPLICATION_DECLINED':
        return `/event/${eventId}/apply`;
      case 'EVENT_EDITED':
      case 'DATE_CHOSEN':
      case 'DATE_CHANGED':
      case 'DATE_RESET':
      case 'USER_PROMOTED':
      case 'USER_DEMOTED':
      case 'USER_JOINED':
      case 'USER_LEFT':
      case 'USER_RSVP':
        return `/event/${eventId}`;

      case 'NEW_POST':
        if (post) {
          return `/event/${eventId}/post/${post.id}`;
        }
        return `/event/${eventId}`;

      case 'NEW_REPLY':
        if (post) {
          return `/event/${eventId}/post/${post.id}`;
        }
        return `/event/${eventId}`;

      case 'USER_MENTIONED':
        if (post) {
          return `/event/${eventId}/post/${post.id}`;
        }
        return `/event/${eventId}`;

      case 'EVENT_REMINDER':
        return `/event/${eventId}`;

      case 'EVENT_INVITE_ACCEPTED':
        return `/event/${eventId}`;

      case 'ADDON_AUTOMATION':
        return notification.discordSyncError
          ? `/event/${eventId}/settings/addons`
          : `/event/${eventId}`;
      case 'ADDON_CONFIG_RESET':
        return `/event/${eventId}`;

      default:
        return `/event/${eventId}`;
    }
  };

  const getNotificationMessage = () => {
    const { type, event, post, author, rsvp } = notification;

    // Helper to get author name
    const getAuthorName = () => {
      if (!author?.user) return 'Someone';
      return author.user.name || author.user.email?.split('@')[0] || 'Someone';
    };

    const authorName = getAuthorName();
    const eventTitle = notification.group?.title || event?.title || 'Event';
    const postTitle = post?.title || 'Post';

    switch (type) {
      case 'EVENT_APPLICATION_RECEIVED':
        return (
          <>
            New application to <strong>{eventTitle}</strong> awaits review
          </>
        );
      case 'EVENT_APPLICATION_APPROVED':
        return (
          <>
            Your application to <strong>{eventTitle}</strong> was approved. Your
            RSVP is Pending.
          </>
        );
      case 'EVENT_APPLICATION_DECLINED':
        return (
          <>
            Your application to <strong>{eventTitle}</strong> was declined
          </>
        );
      case 'EVENT_EDITED':
        if (notification.groupId && post)
          return (
            <>
              <strong>{authorName}</strong> updated <strong>{postTitle}</strong>
            </>
          );
        return (
          <>
            Event Updated: <strong>{eventTitle}</strong>
          </>
        );

      case 'DATE_CHOSEN':
        return (
          <>
            Date Set for <strong>{eventTitle}</strong>
            {rsvp && (
              <>
                . Your RSVP was set to{' '}
                <strong>
                  {rsvp === 'PENDING' ? 'no response' : rsvp.toLowerCase()}
                </strong>
              </>
            )}
          </>
        );

      case 'DATE_CHANGED':
        return (
          <>
            Date Changed for <strong>{eventTitle}</strong>
          </>
        );

      case 'DATE_RESET':
        return (
          <>
            New Date Poll for <strong>{eventTitle}</strong>
          </>
        );

      case 'NEW_POST':
        return (
          <>
            <strong>{authorName}</strong> posted in{' '}
            <strong>{eventTitle}</strong>: <strong>{postTitle}</strong>
          </>
        );

      case 'NEW_REPLY':
        return (
          <>
            <strong>{authorName}</strong> replied to{' '}
            <strong>{postTitle}</strong>
          </>
        );

      case 'USER_MENTIONED':
        return (
          <>
            <strong>{authorName}</strong> mentioned you in{' '}
            <strong>{postTitle}</strong>
          </>
        );

      case 'USER_JOINED':
        return (
          <>
            <strong>{authorName}</strong> Joined <strong>{eventTitle}</strong>
          </>
        );

      case 'USER_LEFT':
        return (
          <>
            <strong>{authorName}</strong> Left <strong>{eventTitle}</strong>
          </>
        );

      case 'USER_PROMOTED':
        return (
          <>
            You&apos;re Now a Moderator of <strong>{eventTitle}</strong>
          </>
        );

      case 'USER_DEMOTED':
        return (
          <>
            Moderator Status Removed for <strong>{eventTitle}</strong>
          </>
        );

      case 'USER_RSVP': {
        const rsvpStatus = rsvp ? rsvp.toLowerCase() : 'responded';
        return (
          <>
            <strong>{authorName}</strong> RSVP&apos;d {rsvpStatus} to{' '}
            <strong>{eventTitle}</strong>
          </>
        );
      }

      case 'EVENT_REMINDER': {
        const { datetime } = notification;
        const formattedTime = datetime ? formatDate(datetime) : 'soon';
        return (
          <>
            Reminder: <strong>{eventTitle}</strong> is starting {formattedTime}
          </>
        );
      }

      case 'FRIEND_REQUEST_RECEIVED':
        return (
          <>
            <strong>{authorName}</strong> sent you a friend request
          </>
        );

      case 'FRIEND_REQUEST_ACCEPTED':
        return (
          <>
            <strong>{authorName}</strong> accepted your friend request
          </>
        );

      case 'GROUP_APPLICATION_RECEIVED':
        return (
          <>
            New application to{' '}
            <strong>{notification.group?.title ?? 'Group'}</strong> awaits
            review
          </>
        );
      case 'GROUP_APPLICATION_APPROVED':
        return (
          <>
            Your application to{' '}
            <strong>{notification.group?.title ?? 'Group'}</strong> was
            approved. You are now a Group member.
          </>
        );
      case 'GROUP_APPLICATION_DECLINED':
        return (
          <>
            Your application to{' '}
            <strong>{notification.group?.title ?? 'Group'}</strong> was declined
          </>
        );
      case 'GROUP_ANNOUNCEMENT':
        return (
          <>
            <strong>
              {notification.groupAnnouncement?.title || 'Group announcement'}
            </strong>
            {notification.groupAnnouncement?.message
              ? `: ${notification.groupAnnouncement.message}`
              : ' — unavailable'}
          </>
        );
      case 'GROUP_DISCORD_SYNC_BLOCKED':
        return (
          <>
            Discord synchronization needs attention. Open Group Discord settings
            to check permissions and retry.
          </>
        );
      case 'GROUP_ONBOARDING_REQUIRED':
        return (
          <>Complete required Group onboarding to access member content.</>
        );
      case 'GROUP_MEMBER_REMOVED':
      case 'GROUP_MEMBER_BANNED':
        return (
          <>
            <strong>{authorName}</strong>{' '}
            {type === 'GROUP_MEMBER_REMOVED'
              ? 'removed you from'
              : 'banned you from'}{' '}
            <strong>{notification.group?.title || 'Group'}</strong>
          </>
        );
      case 'GROUP_INVITE_RECEIVED':
        return (
          <>
            {' '}
            <strong>{authorName}</strong> invited you to{' '}
            <strong>{notification.group?.title || 'Group'}</strong>
            {notification.groupInvite?.status &&
            notification.groupInvite.status !== 'PENDING'
              ? ` — ${notification.groupInvite.status.toLowerCase()}`
              : ''}
          </>
        );
      case 'GROUP_INVITE_ACCEPTED':
        return (
          <>
            <strong>{authorName}</strong> accepted your invitation to{' '}
            <strong>{notification.group?.title || 'Group'}</strong>
          </>
        );

      case 'EVENT_INVITE_RECEIVED':
        return (
          <>
            <strong>{authorName}</strong> invited you to{' '}
            <strong>{eventTitle}</strong>
          </>
        );

      case 'EVENT_INVITE_ACCEPTED':
        return (
          <>
            <strong>{authorName}</strong> accepted your invite to{' '}
            <strong>{eventTitle}</strong>
          </>
        );

      case 'ADDON_AUTOMATION':
        if (notification.discordSyncError && !event)
          return <>{notification.discordSyncError}</>;
        return notification.discordSyncError ? (
          <>
            Discord needs attention in <strong>{eventTitle}</strong>.{' '}
            {notification.discordSyncError} Open Event features to review.
          </>
        ) : (
          <>
            An add-on in <strong>{eventTitle}</strong> has an update for you.
          </>
        );
      case 'ADDON_CONFIG_RESET':
        return (
          <>
            An add-on in <strong>{eventTitle}</strong> was updated — please
            resubmit your responses
          </>
        );

      default:
        return (
          <>
            Notification from <strong>{eventTitle}</strong>
          </>
        );
    }
  };

  // Drawer content for mobile
  const drawerContent = (
    <div className='flex flex-col gap-2 px-4 pb-4 pt-4'>
      {read ? (
        <Button
          variant='ghost'
          className='w-full justify-start'
          onClick={() => {
            setSheetOpen(false);
            markAsUnread(notification._id);
          }}
        >
          <Icons.unread className='size-4 mr-2' />
          Mark as unread
        </Button>
      ) : (
        <Button
          variant='ghost'
          className='w-full justify-start'
          onClick={() => {
            setSheetOpen(false);
            markAsRead(notification._id);
          }}
        >
          <Icons.read className='size-4 mr-2' />
          Mark as read
        </Button>
      )}
      <Button
        variant='destructive-ghost'
        className='w-full justify-start'
        onClick={() => {
          setSheetOpen(false);
          deleteNotification(notification._id);
        }}
      >
        <Icons.delete className='size-4 mr-2' />
        Delete
      </Button>
    </div>
  );

  // Context menu content for desktop
  const contextMenuContent = (
    <>
      {read ? (
        <ContextMenuItem
          onClick={() => markAsUnread(notification._id)}
          className='cursor-pointer'
        >
          <div className='flex items-center gap-3'>
            <Icons.unread className='size-4' />
            <span>Mark as unread</span>
          </div>
        </ContextMenuItem>
      ) : (
        <ContextMenuItem
          onClick={() => markAsRead(notification._id)}
          className='cursor-pointer'
        >
          <div className='flex items-center gap-3'>
            <Icons.read className='size-4' />
            <span>Mark as read</span>
          </div>
        </ContextMenuItem>
      )}
      <ContextMenuItem
        variant='destructive'
        onSelect={e => {
          e.preventDefault();
          deleteNotification(notification._id);
        }}
        className='cursor-pointer'
      >
        <div className='flex items-center gap-3'>
          <Icons.delete className='size-4' />
          <span>Delete</span>
        </div>
      </ContextMenuItem>
    </>
  );

  // Dropdown menu content for desktop
  const dropdownContent = (
    <>
      {read ? (
        <DropdownMenuItem
          onClick={() => markAsUnread(notification._id)}
          className='cursor-pointer'
        >
          <Icons.unread className='size-4' />
          <span>Mark as unread</span>
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem
          onClick={() => markAsRead(notification._id)}
          className='cursor-pointer'
        >
          <Icons.read className='size-4' />
          <span>Mark as read</span>
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        variant='destructive'
        onClick={() => deleteNotification(notification._id)}
        className='cursor-pointer'
      >
        <Icons.delete className='size-4' />
        <span>Delete</span>
      </DropdownMenuItem>
    </>
  );

  const action = getNotificationAction();

  const handleNotificationClick = () => {
    closeMenus();
    // Mark as read when clicking
    if (!read) {
      markAsRead(notification._id);
    }
    // If there's an action, execute it
    if (action) {
      action();
    }
  };

  const notificationInner = (
    <>
      {!read && <div className='size-2 rounded-full bg-primary' />}
      <div className='flex flex-col gap-1 px-2'>
        <p className='text-sm'>{getNotificationMessage()}</p>
        <span className='text-xs text-muted-foreground'>
          {formatDate(createdAt)}
        </span>
      </div>
    </>
  );

  const notificationContent = (
    <div className='relative group'>
      {action ? (
        // Use a button/div for action-based notifications
        <button
          onClick={handleNotificationClick}
          className='hover:bg-accent/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring flex items-center text-card-foreground gap-3 p-2 pr-10 transition-all duration-fast w-full text-left rounded-card'
        >
          {notificationInner}
        </button>
      ) : (
        // Use Link for navigation-based notifications
        <Link
          onClick={handleNotificationClick}
          href={getNotificationLink()}
          className='hover:bg-accent/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring flex items-center text-card-foreground gap-3 p-2 pr-10 transition-all duration-fast rounded-card'
        >
          {notificationInner}
        </Link>
      )}

      <ActionMenuButton
        label={`Notification actions${event?.title || notification.group?.title ? ` for ${event?.title || notification.group?.title}` : ''}`}
        onClick={handleMoreClick}
        onContextMenu={handleContextMenu}
        className={cn(
          'size-8 absolute right-2 top-0 bottom-0 my-auto',
          !isMobile &&
            'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
        )}
        dropdownContent={dropdownContent}
      >
        <Icons.more />
      </ActionMenuButton>
    </div>
  );

  return (
    <ActionMenu
      drawerTitle='Notification Options'
      drawerContent={drawerContent}
      contextMenuContent={contextMenuContent}
      sheetOpen={sheetOpen}
      onSheetOpenChange={setSheetOpen}
      onContextMenu={handleContextMenu}
      onClick={handleClick}
    >
      {notificationContent}
    </ActionMenu>
  );
}
