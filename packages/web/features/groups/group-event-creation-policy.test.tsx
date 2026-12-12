import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConvexProvider, ConvexReactClient } from 'convex/react';
import { getFunctionName } from 'convex/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { GroupAdmissionsSettings } from './group-admissions-settings';
import { GroupEventCreationPolicy } from './group-event-creation-policy';

vi.unmock('convex/react');
vi.unmock('@/convex/_generated/api');
const state = vi.hoisted(() => ({ owner: true }));
vi.mock('@/hooks/convex/use-groups', () => ({
  useGroup: () => ({
    canManageRoles: state.owner,
    canManageMembers: true,
    applicationsEnabled: false,
    applicationQuestions: [],
    eventSharingPolicy: 'MANAGERS',
  }),
}));
vi.mock('./group-settings-panel', () => ({
  GroupSettingsPanel: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/components/organisms/group-application-settings', () => ({
  GroupApplicationSettings: () => null,
}));
vi.mock('@/components/organisms/group-applications', () => ({
  GroupApplications: () => null,
}));
vi.mock('@/components/organisms/group-member-roster', () => ({
  GroupMemberRoster: () => null,
}));
vi.mock('@/components/organisms/group-event-sharing-policy', () => ({
  GroupEventSharingPolicy: () => <p>Independent Event sharing</p>,
}));

const clients: ConvexReactClient[] = [];
const groupId = 'policy-group' as Id<'groups'>;
beforeEach(() => {
  state.owner = true;
});
afterEach(async () => {
  cleanup();
  await Promise.all(clients.splice(0).map(client => client.close()));
});

function fixture({ owner = true, loading = false } = {}) {
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  clients.push(client);
  let context = { policy: 'MANAGERS', canCreate: true, canManagePolicy: owner };
  const listeners = new Set<() => void>();
  const watch = vi.spyOn(client, 'watchQuery').mockImplementation(() => ({
    onUpdate: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    journal: () => undefined,
    localQueryResult: () => (loading ? undefined : context),
  }));
  const mutation = vi.spyOn(client, 'mutation').mockResolvedValue(null);
  return {
    client,
    mutation,
    watch,
    publish: (policy: string) => {
      context = { ...context, policy };
      listeners.forEach(listener => listener());
    },
  };
}

it('saves an owner creation policy beside the existing sharing control', async () => {
  const { client, mutation, watch, publish } = fixture();
  mutation.mockImplementationOnce(async () => {
    publish('MEMBERS');
    return null;
  });
  render(
    <ConvexProvider client={client}>
      <GroupAdmissionsSettings groupId={groupId} />
    </ConvexProvider>
  );
  expect(screen.getByText('Independent Event sharing')).toBeVisible();
  const policy = screen.getByRole('combobox', {
    name: 'Who can create Group Events?',
  });
  expect(policy).toHaveValue('MANAGERS');
  expect(screen.getByText(/completing required onboarding/)).toBeVisible();
  expect(getFunctionName(watch.mock.calls[0][0])).toBe(
    'groupEvents/queries:getCreationContext'
  );
  expect(watch.mock.calls[0][1]).toEqual({ groupId });
  expect(
    screen.getByRole('button', { name: 'Save creation policy' })
  ).toBeDisabled();
  const user = userEvent.setup();
  await user.selectOptions(policy, 'MEMBERS');
  await user.click(
    screen.getByRole('button', { name: 'Save creation policy' })
  );
  expect(getFunctionName(mutation.mock.calls[0][0])).toBe(
    'groupEvents/mutations:setCreationPolicy'
  );
  expect(mutation.mock.calls[0][1]).toEqual({ groupId, policy: 'MEMBERS' });
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Creation policy saved.'
  );
  expect(policy).toHaveValue('MEMBERS');
});

it('retains the selection after a rejected save and allows retry', async () => {
  const { client, mutation } = fixture();
  mutation.mockRejectedValueOnce(new Error('Access changed'));
  render(
    <ConvexProvider client={client}>
      <GroupEventCreationPolicy groupId={groupId} />
    </ConvexProvider>
  );
  const user = userEvent.setup();
  const policy = screen.getByRole('combobox', {
    name: 'Who can create Group Events?',
  });
  await user.selectOptions(policy, 'MEMBERS');
  await user.click(
    screen.getByRole('button', { name: 'Save creation policy' })
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
  expect(policy).toHaveValue('MEMBERS');
  await user.click(
    screen.getByRole('button', { name: 'Save creation policy' })
  );
  await waitFor(() => expect(mutation).toHaveBeenCalledTimes(2));
  expect(screen.getByRole('status')).toHaveTextContent(
    'Creation policy saved.'
  );
});

it('disables the selector and save action while the mutation is pending', async () => {
  const { client, mutation } = fixture();
  let finish!: () => void;
  mutation.mockImplementationOnce(
    () =>
      new Promise<null>(resolve => {
        finish = () => resolve(null);
      })
  );
  render(
    <ConvexProvider client={client}>
      <GroupEventCreationPolicy groupId={groupId} />
    </ConvexProvider>
  );
  const user = userEvent.setup();
  const policy = screen.getByRole('combobox', {
    name: 'Who can create Group Events?',
  });
  await user.selectOptions(policy, 'MEMBERS');
  await user.click(
    screen.getByRole('button', { name: 'Save creation policy' })
  );
  expect(policy).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  finish();
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Creation policy saved.'
  );
});

it.each([{ owner: false }, { loading: true }])(
  'hides the owner control without authoritative owner access (%j)',
  options => {
    const { client } = fixture(options);
    render(
      <ConvexProvider client={client}>
        <GroupEventCreationPolicy groupId={groupId} />
      </ConvexProvider>
    );
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  }
);

it('keeps creation policy out of the moderator Admissions journey', () => {
  state.owner = false;
  const { client } = fixture();
  render(
    <ConvexProvider client={client}>
      <GroupAdmissionsSettings groupId={groupId} />
    </ConvexProvider>
  );
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
});
