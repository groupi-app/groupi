import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { act, createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
interface NativeNode {
  type: unknown;
  props: Record<string, unknown>;
  children: (NativeNode | string)[];
}
interface Mounted {
  root: { findAll: (test: (node: NativeNode) => boolean) => NativeNode[] };
  unmount: () => void;
}
const renderer = require(
  require.resolve('react-test-renderer', {
    paths: [
      dirname(require.resolve('@testing-library/react-native/package.json')),
    ],
  })
) as { create: (element: ReactNode) => Mounted };

const state = vi.hoisted(() => ({
  authenticated: false,
  member: true,
  manager: false,
  pendingReview: false,
  requiresCompletion: false,
  canShareEvents: false,
  canApply: false,
  hasPendingApplication: false,
  hasInvitation: false,
  invitationStatus: 'PENDING',
  push: vi.fn(),
  menu: vi.fn(),
  readRoster: vi.fn(),
  readAdmission: vi.fn(),
}));
vi.unmock('react');
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ groupId: 'group-123' }),
  router: { push: state.push, back: vi.fn() },
}));
vi.mock('uniwind', () => ({
  withUniwind: (component: unknown) => component,
  useCSSVariable: () => 'transparent',
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('../ui/action-menu', () => ({
  useActionMenu: () => ({ showActionMenu: state.menu }),
}));
vi.mock('../ui/user-avatar', () => ({ UserAvatar: 'UserAvatar' }));
vi.mock('./group-discord-settings', () => ({
  GroupDiscordRetiredStatus: () => null,
}));
vi.mock('./group-content-feed', () => ({
  GroupContentFeed: ({ header }: { header: ReactNode }) => (
    <>
      {header}
      <FeedTestMarker />
    </>
  ),
}));
vi.mock('./group-shared-events-screen', () => ({
  GroupSharedEvents: () => <EventsTestMarker />,
}));
vi.mock('./group-invitation-card', () => ({
  GroupInvitationCard: () => <InviteTestMarker />,
}));
vi.mock('../../hooks/use-groups', () => ({
  useGroup: () =>
    state.member
      ? {
          _id: 'group-123',
          name: 'Book club',
          memberCount: 1,
          canManageMembers: state.manager,
          canShareEvents: state.canShareEvents,
          joiningQuestionnaire: {
            requiresCompletion: state.requiresCompletion,
            canAccessMemberContent: !state.requiresCompletion,
          },
        }
      : null,
  useGroupLanding: () => ({
    groupId: 'group-123',
    name: 'Book club',
    description: 'Read together',
  }),
}));
vi.mock('../../hooks/use-group-invitations', () => ({
  useMyGroupInviteForGroup: () =>
    state.hasInvitation
      ? { status: state.invitationStatus, available: true }
      : null,
  useGroupMembers: () => {
    state.readRoster();
    return { page: [{ personId: 'person-123', name: 'Robin' }] };
  },
}));
vi.mock('../../hooks/use-group-applications', () => ({
  useGroupApplicationForm: () => {
    state.readAdmission();
    return {
      applicationsEnabled: true,
      canApply: state.canApply,
      pending: state.hasPendingApplication ? { _id: 'application-123' } : null,
    };
  },
  useMyGroupApplications: () => ({ page: [] }),
  useGroupApplications: () => ({ page: state.pendingReview ? [{}] : [] }),
}));
vi.mock('../../hooks/use-group-questionnaire', () => ({
  useJoiningQuestionnaireAccess: () => ({ canRead: false }),
}));
vi.mock('../../context/global-user-context', () => ({
  useGlobalUser: () => ({
    isAuthenticated: state.authenticated,
    isLoading: false,
  }),
}));
import { GroupDetailScreen, GroupLandingScreen } from './group-screen';
import { Text } from '../ui/text';

function FeedTestMarker() {
  return <Text>Feed</Text>;
}
function EventsTestMarker() {
  return <Text>Upcoming events</Text>;
}
function InviteTestMarker() {
  return <Text>Group invitation</Text>;
}
function children(mount: Mounted) {
  return mount.root
    .findAll(node => node.type === 'Text')
    .map(node => node.props.children);
}
function visibleText(node: NativeNode): string {
  return node.children
    .map(child => (typeof child === 'string' ? child : visibleText(child)))
    .join('');
}
function press(mount: Mounted, label: string) {
  const control = mount.root.findAll(
    node =>
      node.type === 'Pressable' &&
      (node.props.accessibilityLabel === label || visibleText(node) === label)
  )[0];
  expect(control).toBeDefined();
  (control.props.onPress as () => void)();
}
async function mount(screen: () => ReactNode) {
  let mounted: Mounted | undefined;
  await act(async () => {
    mounted = renderer.create(createElement(screen));
  });
  if (!mounted) throw new Error('Screen did not mount');
  return mounted;
}

describe('Native Group home and admission', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(state, {
      authenticated: false,
      member: true,
      manager: false,
      pendingReview: false,
      requiresCompletion: false,
      canShareEvents: false,
      canApply: false,
      hasPendingApplication: false,
      hasInvitation: false,
      invitationStatus: 'PENDING',
    });
  });

  it('puts the compact roster before the upcoming events and mixed feed', async () => {
    const mounted = await mount(GroupDetailScreen);
    const headings = children(mounted);
    expect(headings.indexOf('Members')).toBeGreaterThan(
      headings.indexOf('Book club')
    );
    expect(headings.indexOf('Upcoming events')).toBeGreaterThan(
      headings.indexOf('Members')
    );
    expect(headings.indexOf('Feed')).toBeGreaterThan(
      headings.indexOf('Upcoming events')
    );
    expect(headings).not.toContain('Group tools');
    press(mounted, 'View all members');
    expect(state.push).toHaveBeenCalledWith('/groups/group-123/members');
    await act(async () => mounted.unmount());
  });

  it('puts required onboarding ahead of Group events and members', async () => {
    state.requiresCompletion = true;
    const mounted = await mount(GroupDetailScreen);
    expect(children(mounted)).toContain('Finish onboarding');
    expect(children(mounted)).not.toContain('Feed');
    expect(state.readRoster).not.toHaveBeenCalled();
    press(mounted, 'Finish onboarding');
    expect(state.push).toHaveBeenCalledWith('/groups/group-123/questionnaire');
    await act(async () => mounted.unmount());
  });

  it('collects Group management in settings and surfaces pending review', async () => {
    state.manager = true;
    state.pendingReview = true;
    const mounted = await mount(GroupDetailScreen);
    press(mounted, 'Group options');
    expect(
      state.menu.mock.calls[0][0].options.map(
        ({ label }: { label: string }) => label
      )
    ).toEqual(['Group settings', 'Your membership', 'Share Group link']);
    press(mounted, 'Review applications');
    expect(state.push).toHaveBeenCalledWith(
      '/groups/group-123/settings/admissions'
    );
    await act(async () => mounted.unmount());
  });

  it('shows only landing identity and carries the stable link into sign-in', async () => {
    const mounted = await mount(GroupLandingScreen);
    expect(children(mounted)).toContain('Book club');
    expect(children(mounted)).toContain('Read together');
    expect(state.readAdmission).not.toHaveBeenCalled();
    press(mounted, 'Sign in or sign up');
    expect(state.push).toHaveBeenCalledWith({
      pathname: '/(auth)/sign-in',
      params: { returnTo: '/g/group-123' },
    });
    await act(async () => mounted.unmount());
  });

  it('puts an invitation first while preserving a pending application', async () => {
    Object.assign(state, {
      authenticated: true,
      member: false,
      canApply: true,
      hasPendingApplication: true,
      hasInvitation: true,
    });
    const mounted = await mount(GroupLandingScreen);
    const copy = children(mounted);
    expect(copy.indexOf('Group invitation')).toBeGreaterThan(-1);
    expect(copy.indexOf('Application pending review')).toBeGreaterThan(
      copy.indexOf('Group invitation')
    );
    expect(copy).not.toContain('Apply to join');
    press(mounted, 'Manage application');
    expect(state.push).toHaveBeenCalledWith('/groups/group-123/apply');
    await act(async () => mounted.unmount());
  });
  it.each([false, true])(
    'keeps a past invitation visible beside application actions (pending: %s)',
    async pending => {
      Object.assign(state, {
        authenticated: true,
        member: false,
        canApply: true,
        hasPendingApplication: pending,
        hasInvitation: true,
        invitationStatus: 'DECLINED',
      });
      const mounted = await mount(GroupLandingScreen);
      expect(children(mounted)).toContain('Group invitation');
      const action = pending ? 'Manage application' : 'Apply to join';
      press(mounted, action);
      expect(state.push).toHaveBeenCalledWith('/groups/group-123/apply');
      await act(async () => mounted.unmount());
    }
  );
});
