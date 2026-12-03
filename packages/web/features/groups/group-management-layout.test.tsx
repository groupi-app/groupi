import { act, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupManagementLayout } from './group-management-layout';
import { GroupAddonsSettings } from './group-addons-settings';
import {
  GroupContentSettings,
  LegacyGroupContentIndex,
} from './group-content-settings';
import { GroupSettingsHome } from './group-settings-navigation';
import LegacyDiscordSettings from '@/app/(groups)/groups/[groupId]/settings/discord/page';
import type { Id } from '@/convex/_generated/dataModel';
import { useGroup } from '@/hooks/convex/use-groups';

const groupId = 'group-one' as Id<'groups'>;
const state = vi.hoisted(() => ({
  authenticated: true,
  role: 'OWNER',
  pathname: '/groups/group-one/settings/invitations',
  replace: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ groupId: 'group-one' }),
  usePathname: () => state.pathname,
  useRouter: () => ({ replace: state.replace }),
}));
vi.mock('convex/react', () => ({
  useConvexAuth: () => ({
    isAuthenticated: state.authenticated,
    isLoading: false,
  }),
}));
vi.mock('@/components/organisms/group-discord-settings', () => ({
  GroupDiscordSettings: () => <p>Discord controls</p>,
}));
vi.mock('@/components/organisms/group-forms', () => ({
  GroupForms: ({ settings }: { settings?: boolean }) =>
    settings && <p>Forms controls</p>,
}));
vi.mock('@/components/organisms/group-lists', () => ({
  GroupLists: ({ settings }: { settings?: boolean }) =>
    settings && <p>Lists controls</p>,
}));
vi.mock('@/components/organisms/group-polls', () => ({
  GroupPolls: ({ settings }: { settings?: boolean }) =>
    settings && <p>Polls controls</p>,
}));
vi.mock('@/hooks/convex/use-groups', () => ({
  useGroup: vi.fn(() => ({
    name: 'Neighbors',
    viewerRole: state.role,
    canManageIdentity: state.role === 'OWNER',
    canManageRoles: state.role === 'OWNER',
    canManageMembers: state.role !== 'MEMBER',
    canManageInvitations: state.role !== 'MEMBER',
  })),
}));

beforeEach(() => {
  vi.clearAllMocks();
  state.authenticated = true;
  state.role = 'OWNER';
  state.pathname = '/groups/group-one/settings/invitations';
  window.innerWidth = 1024;
});
describe('Group management navigation', () => {
  it('provides visible settings links and identifies the current screen', () => {
    render(
      <GroupManagementLayout>
        <p>Invitation controls</p>
      </GroupManagementLayout>
    );
    const nav = screen.getByRole('navigation', { name: 'Group settings' });
    expect(nav.closest('aside')).toHaveClass('hidden', 'md:block');
    expect(
      screen.queryByRole('link', { name: 'Announcements' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Invitations' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(screen.getByRole('link', { name: 'Edit Group' })).toHaveAttribute(
      'href',
      '/groups/group-one/edit'
    );
    expect(
      screen.getByRole('link', { name: 'Ownership & safety' })
    ).toHaveAttribute('href', '/groups/group-one/settings/ownership');
  });
  it('keeps owner editing out of moderator navigation', () => {
    state.role = 'MODERATOR';
    render(
      <GroupManagementLayout>
        <p>Manager controls</p>
      </GroupManagementLayout>
    );
    expect(
      screen.queryByRole('link', { name: 'Edit Group' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Discord' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add-ons' })).toHaveAttribute(
      'href',
      '/groups/group-one/settings/addons'
    );
  });
  it('withholds management content from ordinary members', () => {
    state.role = 'MEMBER';
    render(
      <GroupManagementLayout>
        <p>Private manager controls</p>
      </GroupManagementLayout>
    );
    expect(
      screen.queryByText('Private manager controls')
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Return to Group' })
    ).toHaveAttribute('href', '/groups/group-one');
  });
  it('withholds editing from moderators even on a direct edit route', () => {
    state.role = 'MODERATOR';
    render(
      <GroupManagementLayout editing>
        <p>Identity form</p>
      </GroupManagementLayout>
    );
    expect(screen.queryByText('Identity form')).not.toBeInTheDocument();
  });
  it('preserves the destination through sign-in', () => {
    state.authenticated = false;
    render(
      <GroupManagementLayout>
        <p>Private manager controls</p>
      </GroupManagementLayout>
    );
    expect(useGroup).not.toHaveBeenCalled();
    expect(
      screen.getByRole('link', { name: 'Sign in or sign up to open Group' })
    ).toHaveAttribute(
      'href',
      '/sign-in?redirect=%2Fgroups%2Fgroup-one%2Fsettings%2Finvitations'
    );
    expect(
      screen.queryByText('Private manager controls')
    ).not.toBeInTheDocument();
  });
});

it('allows members to open only their personal membership settings', () => {
  state.role = 'MEMBER';
  state.pathname = '/groups/group-one/settings/membership';
  render(
    <GroupManagementLayout>
      <p>Personal controls</p>
    </GroupManagementLayout>
  );
  expect(screen.getByText('Personal controls')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Your membership' })).toHaveAttribute(
    'aria-current',
    'page'
  );
  expect(
    screen.queryByRole('link', { name: 'Admissions' })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Ownership & safety' })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Invitations' })
  ).not.toBeInTheDocument();
});

it.each([
  'admissions',
  'invitations',
  'questionnaire',
  'discord',
  'addons',
  'content',
  'ownership',
])(
  'keeps ordinary members out of %s management after adding personal settings',
  path => {
    state.role = 'MEMBER';
    state.pathname = `/groups/group-one/settings/${path}`;
    render(
      <GroupManagementLayout>
        <p>Private manager controls</p>
      </GroupManagementLayout>
    );
    expect(
      screen.queryByText('Private manager controls')
    ).not.toBeInTheDocument();
    expect(screen.getByText('Group settings unavailable')).toBeInTheDocument();
  }
);

it.each(['OWNER', 'MODERATOR', 'MEMBER'])(
  'redirects the retired sending route to the normal feed for %s without exposing route children',
  role => {
    state.role = role;
    state.pathname = '/groups/group-one/settings/announcements';
    render(
      <GroupManagementLayout>
        <p>Obsolete private sender</p>
      </GroupManagementLayout>
    );
    expect(state.replace).toHaveBeenCalledWith('/groups/group-one');
    expect(useGroup).not.toHaveBeenCalled();
    expect(
      screen.queryByText('Obsolete private sender')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'Group settings' })
    ).not.toBeInTheDocument();
  }
);
it('redirects signed-out retired links without querying Group data; the destination owns sign-in access', () => {
  state.authenticated = false;
  state.pathname = '/groups/group-one/settings/announcements';
  render(
    <GroupManagementLayout>
      <p>Obsolete sender</p>
    </GroupManagementLayout>
  );
  expect(state.replace).toHaveBeenCalledWith('/groups/group-one');
  expect(useGroup).not.toHaveBeenCalled();
  expect(screen.getByRole('link', { name: 'Open Group' })).toHaveAttribute(
    'href',
    '/groups/group-one'
  );
  expect(screen.queryByText('Obsolete sender')).not.toBeInTheDocument();
});

describe('Group settings by screen width', () => {
  it('keeps a category list on narrow screens and opens the default category at the desktop breakpoint', () => {
    state.pathname = '/groups/group-one/settings';
    window.innerWidth = 767;
    render(<GroupSettingsHome />);
    expect(state.replace).not.toHaveBeenCalled();
    const categories = screen.getByRole('navigation', {
      name: 'Group settings categories',
    });
    expect(categories.parentElement).toHaveClass('md:hidden');
    expect(
      within(categories).getByRole('link', { name: 'Content' })
    ).toHaveAttribute('href', '/groups/group-one/settings/content');
    expect(screen.getByRole('link', { name: 'Add-ons' })).toHaveAttribute(
      'href',
      '/groups/group-one/settings/addons'
    );

    act(() => {
      window.innerWidth = 768;
      window.dispatchEvent(new Event('resize'));
    });
    expect(state.replace).toHaveBeenCalledWith(
      '/groups/group-one/settings/admissions'
    );
  });

  it('returns mobile details to the category list for managers', () => {
    render(
      <GroupManagementLayout>
        <p>Invitation controls</p>
      </GroupManagementLayout>
    );
    expect(
      screen.getByRole('link', { name: 'Group settings' })
    ).toHaveAttribute('href', '/groups/group-one/settings');
  });

  it('returns mobile membership details directly to the Group for ordinary members', () => {
    state.pathname = '/groups/group-one/settings/membership';
    state.role = 'MEMBER';
    render(
      <GroupManagementLayout>
        <p>Personal controls</p>
      </GroupManagementLayout>
    );
    expect(
      screen
        .getAllByRole('link', { name: 'Neighbors' })
        .find(link => link.classList.contains('md:hidden'))
    ).toHaveAttribute('href', '/groups/group-one');
  });

  it('preserves legacy Discord settings links and their target on the Add-ons page', () => {
    render(<LegacyDiscordSettings />);
    expect(state.replace).toHaveBeenCalledWith(
      '/groups/group-one/settings/addons#group-discord-heading'
    );
    expect(
      screen.getByRole('link', { name: 'Open Discord settings' })
    ).toHaveAttribute(
      'href',
      '/groups/group-one/settings/addons#group-discord-heading'
    );
  });
});

it('keeps Discord in Add-ons and gives Content its own desktop destination', () => {
  state.pathname = '/groups/group-one/settings/addons';
  render(
    <GroupManagementLayout>
      <GroupAddonsSettings groupId={groupId} />
    </GroupManagementLayout>
  );
  const nav = screen.getByRole('navigation', { name: 'Group settings' });
  expect(within(nav).getByRole('link', { name: 'Content' })).toHaveAttribute(
    'href',
    '/groups/group-one/settings/content'
  );
  expect(within(nav).getByRole('link', { name: 'Add-ons' })).toHaveAttribute(
    'aria-current',
    'page'
  );
  expect(screen.getByRole('heading', { name: 'Discord' })).toHaveAttribute(
    'id',
    'group-discord-heading'
  );
  for (const name of ['Forms', 'Lists', 'Polls']) {
    expect(screen.queryByRole('link', { name })).not.toBeInTheDocument();
  }
});

it('renders all three management sections together without the Discord controls', () => {
  state.pathname = '/groups/group-one/settings/content';
  const { rerender } = render(
    <GroupManagementLayout>
      <GroupContentSettings groupId={groupId} />
    </GroupManagementLayout>
  );
  expect(
    screen.getByRole('heading', { name: 'Content settings' })
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Content' })).toHaveAttribute(
    'aria-current',
    'page'
  );
  for (const name of ['Forms', 'Lists', 'Polls']) {
    const section = screen.getByRole('region', { name });
    expect(section.id).toBe(name.toLowerCase());
    expect(within(section).getByText(`${name} controls`)).toBeInTheDocument();
  }
  expect(screen.queryByText('Discord controls')).not.toBeInTheDocument();

  state.role = 'MEMBER';
  rerender(<GroupContentSettings groupId={groupId} />);
  expect(
    screen.queryByRole('heading', { name: 'Content settings' })
  ).not.toBeInTheDocument();
});

it.each(['forms', 'lists', 'polls'] as const)(
  'redirects the legacy %s index based on management access',
  kind => {
    const { rerender } = render(<LegacyGroupContentIndex kind={kind} />);
    expect(state.replace).toHaveBeenLastCalledWith(
      `/groups/group-one/settings/content#${kind}`
    );
    state.role = 'MEMBER';
    rerender(<LegacyGroupContentIndex kind={kind} />);
    expect(state.replace).toHaveBeenLastCalledWith('/groups/group-one');
  }
);
