'use client';

import { Pin, Lock } from 'lucide-react';
import {
  usePostStateActions,
  PostStateMenuItems,
} from '@/features/discussion/post-state-actions';
import { Doc } from '../../../convex/_generated/dataModel';
import { User } from '@/convex/types';
import { Dialog } from '@/components/ui/dialog';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardActions } from '@/components/ui/card';
import { PostCardSkeleton } from '@/components/skeletons/post-card-skeleton';
export { PostCardSkeleton } from '@/components/skeletons/post-card-skeleton';
import { formatDate } from '@/lib/utils';
import { canDeletePost } from '@/lib/event-permissions';
import Link from 'next/link';
import { DeletePostDialog } from './delete-post-dialog';
import { ReportDialog } from './report-dialog';
import { Icons } from '@/components/icons';
import MemberIcon from '@/components/member-icon';
import { IntegrationAuthor } from '@/components/molecules/integration-author';
import { PostCardContent } from './post-card-content';
import RepliesIcons from './replies-icons';
import { useActionMenu } from '@/hooks/use-action-menu';
import { ActionMenu } from '@/components/ui/action-menu';
import { ActionMenuButton } from '@/components/ui/action-menu-button';
import { useState, useCallback } from 'react';
import type { ComponentProps } from 'react';
import {
  useIsPostMutedFromContext,
  useTogglePostMute,
} from '@/hooks/convex/use-muting';

// Post data with related information
type PostData = Doc<'posts'> & {
  author: {
    kind?: 'user' | 'integration';
    user: Pick<User, 'name' | 'email'>;
  };
  event: Pick<Doc<'events'>, '_id'> & {
    memberships: ComponentProps<typeof MemberIcon>['member'][];
  };
  replies: ComponentProps<typeof RepliesIcons>['replies'];
  replyCount?: number;
  replyCountIsLowerBound?: boolean;
  authorId: string;
  canSetRepliesDisabled?: boolean;
  canPin?: boolean;
};

export function PostCard({
  postData,
  eventDateTime,
  userId,
  userRole,
}: {
  postData: PostData;
  eventDateTime: Date | null;
  userId: string;
  userRole: string;
}) {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const {
    sheetOpen,
    setSheetOpen,
    handleContextMenu: baseHandleContextMenu,
    handleClick,
    handleMoreClick: baseHandleMoreClick,
  } = useActionMenu();

  const {
    _id: id,
    title,
    content,
    author,
    _creationTime: createdAt,
    editedAt,
    replies,
    replyCount,
    replyCountIsLowerBound,
    authorId,
    event,
  } = postData;
  const count = replyCount ?? replies.length;

  const canDelete = author
    ? canDeletePost({
        userId,
        userRole,
        postAuthorId: authorId,
      })
    : false;

  // Muting state (uses bulk context to avoid per-post queries)
  const { isMuted, setOptimisticMuted } = useIsPostMutedFromContext(id);
  const toggleMute = useTogglePostMute();

  const handleToggleMute = async () => {
    setSheetOpen(false);
    await toggleMute(id, isMuted, setOptimisticMuted);
  };

  // Wrap handlers - always allow since mute is available to all
  const handleContextMenu = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      baseHandleContextMenu(e);
    },
    [baseHandleContextMenu]
  );

  const handleMoreClick = useCallback(
    (e: React.MouseEvent) => {
      baseHandleMoreClick(e);
    },
    [baseHandleMoreClick]
  );

  const stateActions = usePostStateActions(postData, () => setSheetOpen(false));
  const isMe = author ? userId === authorId : false;

  if (!author) return null;

  const members = event.memberships;
  const member = members.find(m => m.personId === authorId);

  // Drawer content for mobile
  const drawerContent = (
    <div className='flex flex-col gap-2 px-4 pb-4 pt-4'>
      <Button
        variant='ghost'
        className='w-full justify-start'
        onClick={handleToggleMute}
      >
        {isMuted ? (
          <>
            <Icons.bell className='size-4 mr-2' />
            Unmute Post
          </>
        ) : (
          <>
            <Icons.bellOff className='size-4 mr-2' />
            Mute Post
          </>
        )}
      </Button>
      <PostStateMenuItems state={stateActions} menu='drawer' />
      {!isMe && (
        <Button
          variant='ghost'
          className='w-full justify-start'
          onClick={() => {
            setSheetOpen(false);
            setReportDialogOpen(true);
          }}
        >
          <Icons.flag className='size-4 mr-2' />
          Report Post
        </Button>
      )}
      {isMe && (
        <Button variant='ghost' className='w-full justify-start' asChild>
          <Link href={`/event/${event._id}/post/${id}/edit`}>
            <Icons.edit className='size-4 mr-2' />
            Edit
          </Link>
        </Button>
      )}
      {canDelete && (
        <Button
          variant='destructive-ghost'
          className='w-full justify-start'
          onClick={() => {
            setSheetOpen(false);
            setDeleteDialogOpen(true);
          }}
        >
          <Icons.delete className='size-4 mr-2' />
          Delete
        </Button>
      )}
    </div>
  );

  // Context menu content for desktop
  const contextMenuContent = (
    <>
      <PostStateMenuItems state={stateActions} menu='context' />
      <ContextMenuItem
        onSelect={e => {
          e.preventDefault();
          handleToggleMute();
        }}
        className='cursor-pointer'
      >
        <div className='flex items-center gap-3'>
          {isMuted ? (
            <>
              <Icons.bell className='size-4' />
              <span>Unmute Post</span>
            </>
          ) : (
            <>
              <Icons.bellOff className='size-4' />
              <span>Mute Post</span>
            </>
          )}
        </div>
      </ContextMenuItem>
      {!isMe && (
        <ContextMenuItem
          onSelect={e => {
            e.preventDefault();
            setReportDialogOpen(true);
          }}
          className='cursor-pointer'
        >
          <div className='flex items-center gap-3'>
            <Icons.flag className='size-4' />
            <span>Report Post</span>
          </div>
        </ContextMenuItem>
      )}
      {isMe && (
        <ContextMenuItem className='cursor-pointer' asChild>
          <Link href={`/event/${event._id}/post/${id}/edit`}>
            <div className='flex items-center gap-3'>
              <Icons.edit className='size-4' />
              <span>Edit</span>
            </div>
          </Link>
        </ContextMenuItem>
      )}
      {canDelete && (
        <ContextMenuItem
          variant='destructive'
          onSelect={e => {
            e.preventDefault();
            setDeleteDialogOpen(true);
          }}
          className='cursor-pointer'
        >
          <div className='flex items-center gap-3'>
            <Icons.delete className='size-4' />
            <span>Delete</span>
          </div>
        </ContextMenuItem>
      )}
    </>
  );

  // Dropdown menu content for desktop action button
  const dropdownContent = (
    <>
      <PostStateMenuItems state={stateActions} menu='dropdown' />
      <DropdownMenuItem
        onSelect={e => {
          e.preventDefault();
          handleToggleMute();
        }}
        className='cursor-pointer'
      >
        <div className='flex items-center gap-3'>
          {isMuted ? (
            <>
              <Icons.bell className='size-4' />
              <span>Unmute Post</span>
            </>
          ) : (
            <>
              <Icons.bellOff className='size-4' />
              <span>Mute Post</span>
            </>
          )}
        </div>
      </DropdownMenuItem>
      {!isMe && (
        <DropdownMenuItem
          onSelect={e => {
            e.preventDefault();
            setReportDialogOpen(true);
          }}
          className='cursor-pointer'
        >
          <div className='flex items-center gap-3'>
            <Icons.flag className='size-4' />
            <span>Report Post</span>
          </div>
        </DropdownMenuItem>
      )}
      {isMe && (
        <DropdownMenuItem className='cursor-pointer' asChild>
          <Link href={`/event/${event._id}/post/${id}/edit`}>
            <div className='flex items-center gap-3'>
              <Icons.edit className='size-4' />
              <span>Edit</span>
            </div>
          </Link>
        </DropdownMenuItem>
      )}
      {canDelete && (
        <DropdownMenuItem
          variant='destructive'
          onSelect={e => {
            e.preventDefault();
            setDeleteDialogOpen(true);
          }}
          className='cursor-pointer'
        >
          <div className='flex items-center gap-3'>
            <Icons.delete className='size-4' />
            <span>Delete</span>
          </div>
        </DropdownMenuItem>
      )}
    </>
  );

  const cardContent = (
    <Card treatment='interactive' edge='none' className='w-full group'>
      <CardActions className='absolute top-4 left-3'>
        {author.kind === 'integration' ? (
          <IntegrationAuthor
            name={author.user.name || 'Integration'}
            showName={false}
          />
        ) : member ? (
          <MemberIcon
            itemKey={member._id}
            member={member}
            userId={userId}
            userRole={userRole}
            eventDateTime={eventDateTime}
            className='border-transparent'
            align='start'
          />
        ) : (
          <div className='rounded-full size-10 bg-primary' />
        )}
      </CardActions>
      <CardActions className='absolute top-2 right-2'>
        <ActionMenuButton
          label={`Actions for post ${title}`}
          onClick={handleMoreClick}
          onContextMenu={handleContextMenu}
          className='size-8'
          dropdownContent={dropdownContent}
        >
          <Icons.more className='size-4' />
        </ActionMenuButton>
      </CardActions>
      <CardAction asChild>
        <Link
          data-test='post-card'
          href={`/event/${event._id}/post/${id}`}
          className='block w-full'
        >
          <div className='w-full pt-4 px-5 pb-2'>
            <div className='flex flex-col gap-1'>
              <div className='ml-12 mb-2 flex min-w-0 flex-col pr-12'>
                <div className='flex items-center gap-2'>
                  {postData.pinnedAt !== undefined && (
                    <Pin
                      className='size-4 shrink-0 text-muted-foreground'
                      aria-label='Pinned post'
                    />
                  )}
                  <span className='min-w-0 flex-1 sm:text-xl font-heading text-card-foreground truncate'>
                    {title}
                  </span>
                  {isMuted && (
                    <Icons.bellOff className='size-4 text-muted-foreground flex-shrink-0' />
                  )}
                </div>
                <span className='text-sm text-muted-foreground'>
                  {author.user.name || author.user.email}
                  {author.kind === 'integration' ? (
                    <Badge variant='secondary' className='ml-2'>
                      Integration
                    </Badge>
                  ) : null}
                </span>
              </div>
              {postData.repliesDisabled && (
                <span className='flex items-center gap-1 text-xs text-muted-foreground'>
                  <Lock className='size-3' aria-hidden />
                  Replies locked
                </span>
              )}
              <PostCardContent content={content} />
              <div className='flex items-center justify-between mt-2'>
                <div className='flex flex-col sm:flex-row sm:items-center sm:gap-4'>
                  <span className='text-muted-foreground text-sm'>
                    Created {formatDate(createdAt)}
                  </span>
                  {editedAt &&
                    new Date(editedAt).toISOString() !==
                      new Date(createdAt).toISOString() && (
                      <span className='text-muted-foreground text-sm'>
                        Edited {formatDate(editedAt)}
                      </span>
                    )}
                </div>
                <div className='text-muted-foreground flex items-center gap-1'>
                  <RepliesIcons replies={replies} />
                  <span className='text-sm'>
                    {count}
                    {replyCountIsLowerBound ? '+' : ''}{' '}
                    {count === 1 ? 'reply' : 'replies'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </Link>
      </CardAction>
      {stateActions.error && (
        <p role='alert' className='px-5 pb-3 text-sm text-error'>
          {stateActions.error}
        </p>
      )}
    </Card>
  );

  return (
    <>
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <ActionMenu
          drawerTitle='Post Options'
          drawerContent={drawerContent}
          contextMenuContent={contextMenuContent}
          sheetOpen={sheetOpen}
          onSheetOpenChange={setSheetOpen}
          onContextMenu={handleContextMenu}
          onClick={handleClick}
        >
          {cardContent}
        </ActionMenu>
        <DeletePostDialog id={id} eventId={event._id} />
      </Dialog>
      <Dialog open={reportDialogOpen} onOpenChange={setReportDialogOpen}>
        <ReportDialog
          targetType='POST'
          targetId={id}
          targetLabel={title}
          onClose={() => setReportDialogOpen(false)}
        />
      </Dialog>
    </>
  );
}

PostCard.Skeleton = PostCardSkeleton;
