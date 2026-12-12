import {
  Children,
  isValidElement,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  group: {
    canManageIdentity: false,
    canManageMembers: true,
    canManageRoles: false,
    canManageInvitations: true,
  },
  loading: false,
  push: vi.fn(),
}));

vi.mock('expo-router', () => ({
  Redirect: 'Redirect',
  useLocalSearchParams: () => ({ groupId: 'group-one' }),
  router: { push: state.push },
}));
vi.mock('uniwind', () => ({
  withUniwind: (component: unknown) => component,
  useCSSVariable: () => 'transparent',
}));
vi.mock('../../hooks/use-groups', () => ({
  useGroup: () => (state.loading ? undefined : state.group),
}));
vi.mock('../templates/detail-screen-template', () => ({
  DetailScreenTemplate: 'DetailScreenTemplate',
}));
vi.mock('./group-discord-settings', () => ({
  GroupDiscordSettings: 'DiscordSettings',
}));
vi.mock('./group-discord-connect', () => ({
  GroupDiscordConnect: 'DiscordConnect',
}));
vi.mock('./group-ownership-transfer', () => ({
  GroupOwnershipTransfer: 'OwnershipTransfer',
}));
vi.mock('./group-leave-control', () => ({
  GroupLeaveControl: 'GroupLeaveControl',
}));
vi.mock('./group-application-review-screen', () => ({
  GroupApplicationReviewScreen: 'ReviewScreen',
}));
vi.mock('./group-application-settings', () => ({
  GroupApplicationSettings: 'ApplicationSettings',
}));
vi.mock('./group-event-sharing-policy', () => ({
  GroupEventSharingPolicy: 'EventSharingPolicy',
}));
vi.mock('./group-event-creation-policy', () => ({
  GroupEventCreationPolicy: 'EventCreationPolicy',
}));
vi.mock('./group-form', () => ({ GroupForm: 'GroupForm' }));
vi.mock('./group-ordinary-forms', () => ({
  GroupFormPolicy: 'GroupFormPolicy',
  GroupFormsHub: 'GroupFormsHub',
}));
vi.mock('./group-persistent-lists', () => ({
  GroupListPolicy: 'GroupListPolicy',
  GroupListsHub: 'GroupListsHub',
}));
vi.mock('./group-polls', () => ({
  GroupPollPolicy: 'GroupPollPolicy',
  GroupPollsHub: 'GroupPollsHub',
}));

import LegacyFormsRoute from '../../../app/groups/[groupId]/forms/index';
import LegacyFormPolicyRoute from '../../../app/groups/[groupId]/forms/policy';
import LegacyListsRoute from '../../../app/groups/[groupId]/lists/index';
import LegacyListPolicyRoute from '../../../app/groups/[groupId]/lists/policy';
import LegacyPollsRoute from '../../../app/groups/[groupId]/polls/index';
import LegacyPollPolicyRoute from '../../../app/groups/[groupId]/polls/policy';
import GroupAddonsRoute from '../../../app/groups/[groupId]/settings/addons';
import GroupContentRoute from '../../../app/groups/[groupId]/settings/content';
import GroupSettingsRoute from '../../../app/groups/[groupId]/settings/index';
import {
  GroupAdmissionsSettingsScreen,
  GroupSettingsSection,
} from './group-settings-screen';

beforeEach(() => {
  state.group.canManageRoles = false;
  state.group.canManageMembers = true;
  state.group.canManageInvitations = true;
  state.loading = false;
  state.push.mockReset();
});

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [
    node,
    ...Children.toArray(node.props.children as ReactNode).flatMap(elements),
  ];
}

it('opens Content and Add-ons separately from the manager settings categories', () => {
  const tree = elements(GroupSettingsRoute());
  expect(tree.some(row => row.props.accessibilityLabel === 'Discord')).toBe(
    false
  );
  const sections = tree.filter(row =>
    ['Content', 'Add-ons'].includes(String(row.props.accessibilityLabel))
  );
  expect(sections.map(row => row.props.accessibilityLabel)).toEqual([
    'Content',
    'Add-ons',
  ]);
  sections.forEach(row => (row.props.onPress as () => void)());
  expect(state.push.mock.calls).toEqual([
    ['/groups/group-one/settings/content'],
    ['/groups/group-one/settings/addons'],
  ]);
});

function renderSection(route: typeof GroupContentRoute) {
  const routeElement = route() as ReactElement<
    ComponentProps<typeof GroupSettingsSection>
  >;
  return elements(GroupSettingsSection(routeElement.props));
}

it('puts all three tool sections and owner policies on Content, with Discord in Add-ons', () => {
  state.group.canManageRoles = true;
  const content = renderSection(GroupContentRoute);
  expect(content[0].props.title).toBe('Content settings');
  expect(
    content
      .filter(row => row.props.accessibilityRole === 'header')
      .map(row => row.props.children)
  ).toEqual(['Forms', 'Lists', 'Polls']);
  expect(content.map(row => row.type)).toEqual(
    expect.arrayContaining([
      'GroupFormPolicy',
      'GroupFormsHub',
      'GroupListPolicy',
      'GroupListsHub',
      'GroupPollPolicy',
      'GroupPollsHub',
    ])
  );
  expect(content.some(row => row.type === 'DiscordSettings')).toBe(false);
  const addons = renderSection(GroupAddonsRoute);
  expect(addons.some(row => row.type === 'DiscordSettings')).toBe(true);
  expect(
    addons
      .filter(row => row.props.accessibilityRole === 'header')
      .map(row => row.props.children)
  ).toEqual(['Discord']);
});

it('retains the management lists for moderators and hides owner-only policies', () => {
  const content = renderSection(GroupContentRoute);
  expect(content.map(row => row.type)).toEqual(
    expect.arrayContaining(['GroupFormsHub', 'GroupListsHub', 'GroupPollsHub'])
  );
  expect(content.some(row => String(row.type).endsWith('Policy'))).toBe(false);
});

it.each([true, false])(
  'shows the creation policy only in owner Admissions settings (owner: %s)',
  owner => {
    state.group.canManageRoles = owner;
    const screen = GroupAdmissionsSettingsScreen() as ReactElement<{
      settings: ReactNode;
    }>;
    const controls = elements(screen.props.settings);
    expect(controls.some(row => row.type === 'EventCreationPolicy')).toBe(
      owner
    );
  }
);

it.each([
  ['Forms', LegacyFormsRoute],
  ['Forms policy', LegacyFormPolicyRoute],
  ['Lists', LegacyListsRoute],
  ['Lists policy', LegacyListPolicyRoute],
  ['Polls', LegacyPollsRoute],
  ['Polls policy', LegacyPollPolicyRoute],
] as const)(
  'routes the former %s page based on Group permissions',
  (_, route) => {
    state.loading = true;
    expect(elements(route()).some(row => row.type === 'Redirect')).toBe(false);
    state.loading = false;
    expect(elements(route())[0].props.href).toBe(
      '/groups/group-one/settings/content'
    );
    state.group.canManageMembers = false;
    expect(elements(route())[0].props.href).toBe('/groups/group-one');
  }
);

it('keeps the management index private to Group managers', () => {
  state.group.canManageMembers = false;
  state.group.canManageInvitations = false;
  expect(
    elements(GroupSettingsRoute()).some(
      row =>
        row.props.accessibilityLabel === 'Add-ons' ||
        row.props.accessibilityLabel === 'Content'
    )
  ).toBe(false);
  expect(
    renderSection(GroupContentRoute).some(row => row.type === 'GroupFormsHub')
  ).toBe(false);
});

it.each([
  { owner: true, target: 'settings' },
  { owner: false, target: 'answers' },
])(
  'opens the appropriate questionnaire screen for a manager (owner: $owner)',
  ({ owner, target }) => {
    state.group.canManageRoles = owner;
    const questionnaire = elements(GroupSettingsRoute()).find(
      row => row.props.accessibilityLabel === 'Questionnaire'
    );
    expect(questionnaire).toBeDefined();
    (questionnaire?.props.onPress as () => void)();
    expect(state.push).toHaveBeenCalledWith(
      `/groups/group-one/questionnaire/${target}`
    );
  }
);
