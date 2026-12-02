import {
  Children,
  isValidElement,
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
  push: vi.fn(),
}));

vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ groupId: 'group-one' }),
  router: { push: state.push },
}));
vi.mock('uniwind', () => ({
  withUniwind: (component: unknown) => component,
  useCSSVariable: () => 'transparent',
}));
vi.mock('../../hooks/use-groups', () => ({ useGroup: () => state.group }));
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
vi.mock('./group-form', () => ({ GroupForm: 'GroupForm' }));

import GroupSettingsRoute from '../../../app/groups/[groupId]/settings/index';

beforeEach(() => {
  state.group.canManageRoles = false;
  state.group.canManageMembers = true;
  state.group.canManageInvitations = true;
  state.push.mockReset();
});

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [
    node,
    ...Children.toArray(node.props.children as ReactNode).flatMap(elements),
  ];
}

it('takes a Group manager to Add-ons from the settings categories', () => {
  const tree = elements(GroupSettingsRoute());
  expect(tree.some(row => row.props.accessibilityLabel === 'Discord')).toBe(
    false
  );
  const addons = tree.find(row => row.props.accessibilityLabel === 'Add-ons');
  expect(addons).toBeDefined();
  (addons?.props.onPress as () => void)();
  expect(state.push).toHaveBeenCalledWith('/groups/group-one/settings/addons');
});

it('keeps the management index private to Group managers', () => {
  state.group.canManageMembers = false;
  state.group.canManageInvitations = false;
  expect(
    elements(GroupSettingsRoute()).some(
      row => row.props.accessibilityLabel === 'Add-ons'
    )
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
