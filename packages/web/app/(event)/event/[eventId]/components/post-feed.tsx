'use client';

import type { ComponentProps } from 'react';
import type { Doc, Id } from '@/convex/_generated/dataModel';
import { PostCard } from '@/components/post-card';
import { NewContentMenu } from '@/features/content';
import { ContentFeed } from '@/features/content/feed';
import { MutedPostsProvider } from '@/hooks/convex/use-muting';
import { canCreatePosts, type EventPermissions } from '@/lib/event-permissions';

interface PostFeedProps {
  data: {
    event: Pick<Doc<'events'>, '_id' | 'chosenDateTime'>;
    userMembership: Pick<Doc<'memberships'>, 'personId' | 'role'> | null;
    viewerPersonId?: Id<'persons'>;
    effectiveRole?: Doc<'memberships'>['role'];
    permissions?: EventPermissions;
  };
  members?: ComponentProps<typeof PostCard>['postData']['event']['memberships'];
}

export function PostFeed({ data, members = [] }: PostFeedProps) {
  const { event, userMembership, permissions } = data;
  const eventId = event._id;
  const personId = data.viewerPersonId ?? userMembership?.personId;
  const role = data.effectiveRole ?? userMembership?.role;
  if (!personId || !role) return null;
  const eventDateTime = event.chosenDateTime
    ? new Date(event.chosenDateTime)
    : null;

  return (
    <MutedPostsProvider>
      <ContentFeed
        parent={{ eventId }}
        newAction={
          canCreatePosts(role, permissions) && (
            <NewContentMenu
              basePath={`/event/${eventId}`}
              context='event'
              allowed={{ post: true, form: true, list: true, poll: true }}
            />
          )
        }
        renderPost={({ scope, post }) =>
          scope === 'EVENT' && (
            <PostCard
              postData={{
                ...post,
                author: post.author ?? {
                  user: { name: 'Unavailable user', email: null },
                },
                event: { _id: eventId, memberships: members },
                replies: post.recentReplyAuthors.map(author => ({
                  _creationTime: author._creationTime,
                  author,
                })),
              }}
              eventDateTime={eventDateTime}
              userId={personId}
              userRole={role}
            />
          )
        }
      />
    </MutedPostsProvider>
  );
}
