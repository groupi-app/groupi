import type { ComponentProps, ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { PostFeed } from '@/app/(event)/event/[eventId]/components/post-feed';

const post = {
  _id: 'event-post',
  title: 'Discussion post',
  author: null,
  recentReplyAuthors: [{ id: 'reply-author', _creationTime: 1 }],
};
vi.mock('@/components/post-card', () => ({
  PostCard: ({
    postData,
  }: {
    postData: {
      title: string;
      event: { _id: string };
      replies: { author: { id: string } }[];
    };
  }) => (
    <article>
      {postData.title} under {postData.event._id}
      <span>{postData.replies[0]?.author.id}</span>
    </article>
  ),
}));
vi.mock('@/features/content/feed', () => ({
  ContentFeed: ({
    parent,
    newAction,
    renderPost,
  }: {
    parent: { eventId: string };
    newAction: ReactNode;
    renderPost: (row: { scope: string; post: typeof post }) => ReactNode;
  }) => (
    <section aria-label={`${parent.eventId} feed`}>
      {newAction}
      {renderPost({ scope: 'EVENT', post })}
      {renderPost({ scope: 'GROUP', post: { ...post, title: 'Group post' } })}
    </section>
  ),
}));
vi.mock('@/features/content', () => ({
  NewContentMenu: ({
    basePath,
    allowed,
  }: {
    basePath: string;
    allowed: Record<string, boolean>;
  }) => (
    <button aria-label={`New content for ${basePath}`}>
      {Object.keys(allowed)
        .filter(key => allowed[key])
        .join(', ')}
    </button>
  ),
}));
vi.mock('@/hooks/convex/use-muting', () => ({
  MutedPostsProvider: ({ children }: { children: ReactNode }) => children,
}));

const data = {
  event: { _id: 'picnic' as Id<'events'> },
  userMembership: { personId: 'viewer' as Id<'persons'>, role: 'ATTENDEE' },
  permissions: {
    createPosts: 'EVERYONE',
    inviteMembers: 'MODERATOR',
    viewAttendeeList: 'EVERYONE',
  },
} satisfies ComponentProps<typeof PostFeed>['data'];

afterEach(cleanup);

it('renders Event posts and their reply previews in the shared feed', () => {
  render(<PostFeed data={data} />);

  expect(screen.getByRole('region', { name: 'picnic feed' })).toBeVisible();
  expect(screen.getByText('Discussion post under picnic')).toBeVisible();
  expect(screen.getByText('reply-author')).toBeVisible();
  expect(screen.queryByText('Group post under picnic')).toBeNull();
});

it('offers one New action for every feed type only when Event policy permits creation', () => {
  const { rerender } = render(<PostFeed data={data} />);

  expect(
    screen.getByRole('button', { name: 'New content for /event/picnic' })
  ).toHaveTextContent('post, form, list, poll');
  rerender(
    <PostFeed
      data={{
        ...data,
        permissions: { ...data.permissions, createPosts: 'MODERATOR' },
      }}
    />
  );
  expect(screen.queryByRole('button', { name: /new content/i })).toBeNull();
  expect(screen.getByText('Discussion post under picnic')).toBeVisible();
});
