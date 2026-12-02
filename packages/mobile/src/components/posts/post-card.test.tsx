import { router } from 'expo-router';
import { Children, isValidElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PostCard } from './post-card';

const mocks = vi.hoisted(() => ({
  showActionMenu: vi.fn(),
  showConfirmDialog: vi.fn(),
  togglePostMute: vi.fn(),
  deletePost: vi.fn(),
  createReport: vi.fn(),
  useIsPostMuted: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('../ui/action-menu', () => ({
  useActionMenu: () => ({ showActionMenu: mocks.showActionMenu }),
}));

vi.mock('../ui/confirm-dialog', () => ({
  showConfirmDialog: mocks.showConfirmDialog,
}));

vi.mock('../../hooks/use-posts', () => ({
  useDeletePost: () => mocks.deletePost,
}));

vi.mock('../../hooks/use-muting', () => ({
  useIsPostMuted: mocks.useIsPostMuted,
  useTogglePostMute: () => mocks.togglePostMute,
}));

vi.mock('../../hooks/use-reports', () => ({
  useCreateReport: () => mocks.createReport,
}));

vi.mock('@groupi/shared/platform', () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

vi.mock('../ui/user-avatar', () => ({ UserAvatar: 'UserAvatar' }));
vi.mock('../members/member-avatar', () => ({
  MemberAvatar: 'MemberAvatar',
}));

vi.mock('../molecules', () => ({
  Timestamp: 'Timestamp',
}));

vi.mock('../ui/card', () => ({
  Card: 'Card',
}));

vi.mock('../ui/text', () => ({
  Text: 'Text',
}));

const post = {
  _id: 'post-123',
  title: 'Packing list',
  content: '<p>Bring warm clothes.</p>',
  _creationTime: 1,
  authorId: 'person-author',
  author: { name: 'Avery', image: null },
  replyCount: 2,
};

function createPostCard({
  currentPersonId = 'person-current',
  userRole = 'ATTENDEE',
}: {
  currentPersonId?: string;
  userRole?: string;
} = {}) {
  return PostCard({
    post,
    eventId: 'event-123',
    currentPersonId,
    userRole,
  });
}

function menuOptions() {
  return mocks.showActionMenu.mock.calls[0][0].options as Array<{
    label: string;
    icon?: string;
    destructive?: boolean;
    showChevron?: boolean;
    onPress: () => void;
  }>;
}

describe('PostCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.useIsPostMuted.mockReturnValue({ isMuted: false });
  });

  it('opens the post on a normal press', () => {
    const card = createPostCard();

    card.props.onPress();

    expect(router.push).toHaveBeenCalledWith('/event/event-123/post/post-123');
    expect(mocks.showActionMenu).not.toHaveBeenCalled();
  });

  it('makes feed post pinning discoverable and announces bounded reply counts', () => {
    const onPress = vi.fn();
    const card = PostCard({
      post: {
        ...post,
        replyCount: 20,
        replyCountIsLowerBound: true,
        unreadCount: 3,
        unreadCountIsLowerBound: true,
      },
      groupId: 'group-123',
      currentPersonId: 'person-current',
      pinAction: { label: 'Pin', onPress },
    });
    const [body, menu] = card.props.children;

    expect(body.props.accessibilityLabel).toContain('20+ replies');
    expect(body.props.accessibilityLabel).toContain('3+ unread notifications');
    expect(menu.props.title).toBe(post.title);
    menu.props.onPress();
    const [pin] = menuOptions();
    expect(pin.label).toBe('Pin');
    pin.onPress();
    expect(onPress).toHaveBeenCalledOnce();
  });

  it('keeps paragraph and list boundaries in the preview without exposing HTML entities', () => {
    const card = PostCard({
      post: {
        ...post,
        content:
          '<p>First paragraph</p><p>Second &amp; third<br>Next line</p><ol><li>Bring snacks</li><li>Bring water</li></ol>',
      },
      eventId: 'event-123',
      currentPersonId: 'person-current',
    });
    const children = Children.toArray(
      card.props.children.props.children as ReactNode
    );
    const preview = children.find(
      child =>
        isValidElement<{ numberOfLines?: number }>(child) &&
        child.props.numberOfLines === 3
    );

    expect(isValidElement(preview) && preview.props).toEqual(
      expect.objectContaining({
        children:
          'First paragraph\nSecond & third\nNext line\n1. Bring snacks\n2. Bring water',
      })
    );
  });

  it('offers mute and report actions for another member post', () => {
    const card = createPostCard();

    card.props.onLongPress();

    expect(mocks.showActionMenu).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Packing list' })
    );
    const options = menuOptions();
    expect(options.map(option => option.label)).toEqual([
      'Mute Post',
      'Report Post',
    ]);
    expect(options).toEqual([
      expect.objectContaining({ icon: 'notifications-off-outline' }),
      expect.objectContaining({ icon: 'flag-outline' }),
    ]);

    options[0].onPress();
    options[1].onPress();

    expect(mocks.togglePostMute).toHaveBeenCalledWith('post-123');
    expect(mocks.createReport).toHaveBeenCalledWith({
      targetType: 'POST',
      targetId: 'post-123',
      reason: 'INAPPROPRIATE_CONTENT',
    });
  });

  it('offers unmute, edit, and delete actions to the author', async () => {
    mocks.useIsPostMuted.mockReturnValue({ isMuted: true });
    mocks.deletePost.mockResolvedValue(undefined);
    const card = createPostCard({ currentPersonId: 'person-author' });

    card.props.onLongPress();

    const options = menuOptions();
    expect(options.map(option => option.label)).toEqual([
      'Unmute Post',
      'Edit Post',
      'Delete Post',
    ]);
    expect(options[2].destructive).toBe(true);
    expect(options[0].icon).toBe('notifications-outline');
    expect(options[1]).toEqual(
      expect.objectContaining({ icon: 'create-outline', showChevron: true })
    );
    expect(options[2].icon).toBe('trash-outline');

    options[1].onPress();
    options[2].onPress();

    expect(router.push).toHaveBeenCalledWith(
      '/event/event-123/post/post-123/edit'
    );
    expect(mocks.showConfirmDialog).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Delete Post', destructive: true })
    );

    const confirmation = mocks.showConfirmDialog.mock.calls[0][0] as {
      onConfirm: () => Promise<void>;
    };
    await confirmation.onConfirm();

    expect(mocks.deletePost).toHaveBeenCalledWith({ postId: 'post-123' });
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Post deleted');
  });

  it('lets moderators report or delete another member post', () => {
    const card = createPostCard({ userRole: 'MODERATOR' });

    card.props.onLongPress();

    const options = menuOptions();
    expect(options.map(option => option.label)).toEqual([
      'Mute Post',
      'Report Post',
      'Delete Post',
    ]);
    expect(options.some(option => option.label === 'Edit Post')).toBe(false);
  });
});

it('labels an integration author and avoids member profile access', () => {
  const card = PostCard({
    post: {
      ...post,
      authorId: 'integration-id',
      author: { name: 'Calendar companion', kind: 'integration' },
    },
    eventId: 'event-123',
    currentPersonId: 'person-current',
  });
  const section = Children.toArray(
    card.props.children.props.children as ReactNode
  )[0];
  expect(isValidElement(section)).toBe(true);
  const row = isValidElement<{ children: ReactNode }>(section)
    ? Children.toArray(section.props.children)
    : [];
  expect(isValidElement(row[0]) && row[0].type).toBe('UserAvatar');
  expect(isValidElement(row[0]) && row[0].props).not.toHaveProperty('personId');
});

it('opens canonical Group posts and Group manager edit routes without Event IDs', () => {
  vi.clearAllMocks();
  mocks.useIsPostMuted.mockReturnValue({ isMuted: false });
  const card = PostCard({
    post,
    groupId: 'group-123',
    currentPersonId: 'person-current',
    userRole: 'OWNER',
  });
  card.props.onPress();
  expect(router.push).toHaveBeenCalledWith('/groups/group-123/posts/post-123');
  card.props.onLongPress();
  const options = menuOptions();
  options.find(option => option.label === 'Edit Post')?.onPress();
  expect(router.push).toHaveBeenCalledWith(
    '/groups/group-123/posts/post-123/edit'
  );
});

it('announces pinned and locked state without removing historical reply counts', () => {
  const card = PostCard({
    post: { ...post, pinnedAt: 100, repliesDisabled: true },
    eventId: 'event',
    currentPersonId: 'reader',
  });
  expect(card.props.accessibilityLabel).toBe(
    'Pinned, Packing list, by Avery, replies closed, 2 replies'
  );
  card.props.onPress();
  expect(router.push).toHaveBeenCalledWith('/event/event/post/post-123');
});
