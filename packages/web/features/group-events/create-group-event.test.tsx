import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Id } from '@/convex/_generated/dataModel';
import { ConvexError } from 'convex/values';
import { beforeEach, expect, it, vi } from 'vitest';
import GroupCreateEventPage from '@/app/(newEvent)/create/group/[groupId]/page';
import { CreateWizard } from '@/app/(newEvent)/create/components/create-wizard';
vi.unmock('@/convex/_generated/api');

const { create, useGroup, useCreationContext, replace, push, toastError } =
  vi.hoisted(() => ({
    create: vi.fn(),
    useGroup: vi.fn(),
    useCreationContext: vi.fn(),
    replace: vi.fn(),
    push: vi.fn(),
    toastError: vi.fn(),
  }));
vi.mock('convex/react', async importOriginal => ({
  ...(await importOriginal<typeof import('convex/react')>()),
  useMutation: () => create,
  useQuery: () => useCreationContext(),
}));
vi.mock('@/context/global-user-context', () => ({
  useGlobalUser: () => ({ user: null, person: null, isLoading: false }),
}));
vi.mock('@/hooks/convex/use-groups', () => ({ useGroup }));
vi.mock('@/components/smart-date-input', () => ({
  SmartDateInput: () => null,
}));
vi.mock('@/hooks/convex/use-file-upload', () => ({
  ALLOWED_MIME_TYPES: { IMAGE: ['image/png'] },
  MAX_FILE_SIZE: 1024,
  useFileUpload: () => ({ uploadFile: vi.fn() }),
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ groupId: 'picnic-group' }),
  useRouter: () => ({ replace, push }),
}));
vi.mock('@/components/molecules/multi-date-time-selector', () => ({
  MultiDateTimeSelector: ({
    onChange,
  }: {
    onChange: (dates: { start: Date }[]) => void;
  }) => (
    <button
      onClick={() =>
        onChange([
          { start: new Date('2090-06-07T16:30:00.000Z') },
          { start: new Date('2090-06-08T16:30:00.000Z') },
        ])
      }
    >
      Choose poll dates
    </button>
  ),
}));
vi.mock('@/features/addons/creation', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/addons/creation')>()),
  CreateWizardTemplatePicker: () => null,
}));
vi.mock('sonner', () => ({
  toast: { error: toastError, success: vi.fn() },
}));

beforeEach(() => {
  vi.clearAllMocks();
  useGroup.mockReturnValue({ name: 'Picnic Group', canShareEvents: true });
  create.mockResolvedValue({ eventId: 'picnic-event' });
  useCreationContext.mockReturnValue({ canCreate: false });
});

async function advanceToGroupFormSubmission(category?: string) {
  const user = userEvent.setup();
  render(<GroupCreateEventPage />);
  if (category) await user.click(screen.getByRole('radio', { name: category }));
  expect(screen.getByText('Picnic Group')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Back to group' })).toHaveAttribute(
    'href',
    '/groups/picnic-group'
  );
  expect(
    screen.queryByRole('combobox', { name: 'Event Visibility' })
  ).toBeNull();
  await user.type(screen.getByRole('textbox', { name: /title/i }), 'Picnic');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(await screen.findByRole('button', { name: 'Decide later' }));
  await screen.findByRole('heading', { name: 'Permissions' });
  await user.click(screen.getByRole('button', { name: 'Next' }));
  return {
    user,
    submit: await screen.findByRole('button', { name: 'Create Event' }),
  };
}

it('creates an undated event for the Group through the standard wizard', async () => {
  const { user, submit } = await advanceToGroupFormSubmission();
  await user.click(submit);

  await waitFor(() =>
    expect(replace).toHaveBeenCalledWith('/event/picnic-event')
  );
  expect(create).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      groupId: 'picnic-group',
      title: 'Picnic',
      visibility: 'PRIVATE',
      timezone: expect.any(String),
      chosenDateTime: undefined,
      potentialDateTimeOptions: undefined,
    })
  );
});

it('keeps the wizard draft and explains when sharing permission is lost at submission', async () => {
  create.mockRejectedValueOnce(new ConvexError({ code: 'FORBIDDEN' }));
  const { user, submit } = await advanceToGroupFormSubmission();
  await user.click(submit);

  await waitFor(() =>
    expect(toastError).toHaveBeenCalledWith(
      'You no longer have permission to share events with this group.'
    )
  );
  expect(replace).not.toHaveBeenCalled();
  await user.click(submit);
  await waitFor(() =>
    expect(replace).toHaveBeenCalledWith('/event/picnic-event')
  );
  expect(create).toHaveBeenCalledTimes(2);
});

it('does not show the wizard for a member who cannot share with this Group', () => {
  useGroup.mockReturnValue({ name: 'Picnic Group', canShareEvents: false });
  render(<GroupCreateEventPage />);

  expect(screen.getByRole('alert')).toHaveTextContent('permission');
  expect(screen.queryByRole('textbox', { name: /title/i })).toBeNull();
  expect(create).not.toHaveBeenCalled();
});

it('keeps the standalone event visibility control', () => {
  render(<CreateWizard />);
  expect(
    screen.getByRole('combobox', { name: 'Event Visibility' })
  ).toBeVisible();
});

it('creates an owning Group Event through the same wizard when sharing is unavailable', async () => {
  useGroup.mockReturnValue({ name: 'Picnic Group', canShareEvents: false });
  useCreationContext.mockReturnValue({ canCreate: true });
  const { user, submit } = await advanceToGroupFormSubmission();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  await user.click(submit);
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'GROUP',
        groupId: 'picnic-group',
        visibility: 'PRIVATE',
      })
    )
  );
});

it('defaults to Independent and offers an explicit Group Event choice when both are permitted', async () => {
  useCreationContext.mockReturnValue({ canCreate: true });
  const { user, submit } = await advanceToGroupFormSubmission('Group Event');
  expect(screen.getByRole('radio', { name: 'Group Event' })).toBeChecked();
  await user.click(submit);
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'GROUP', groupId: 'picnic-group' })
    )
  );
});

it('keeps Independent as the initial choice when both capabilities are available', () => {
  useCreationContext.mockReturnValue({ canCreate: true });
  render(<GroupCreateEventPage />);
  expect(
    screen.getByRole('radio', { name: 'Independent Event' })
  ).toBeChecked();
});

it('preserves the title draft when choosing the Group Event category', async () => {
  useCreationContext.mockReturnValue({ canCreate: true });
  const user = userEvent.setup();
  render(<GroupCreateEventPage />);
  await user.type(screen.getByRole('textbox', { name: /title/i }), 'My plans');
  await user.click(screen.getByRole('radio', { name: 'Group Event' }));
  expect(screen.getByRole('textbox', { name: /title/i })).toHaveValue(
    'My plans'
  );
  expect(screen.getByText(/Group membership governs access/)).toBeVisible();
});

it('retains a Group Event draft after canonical creation authority is revoked', async () => {
  useGroup.mockReturnValue({ name: 'Picnic Group', canShareEvents: false });
  useCreationContext.mockReturnValue({ canCreate: true });
  create.mockRejectedValueOnce(new ConvexError({ code: 'FORBIDDEN' }));
  const { user, submit } = await advanceToGroupFormSubmission();
  await user.click(submit);
  await waitFor(() =>
    expect(toastError).toHaveBeenCalledWith(
      'You no longer have permission to create Group Events for this group.'
    )
  );
  expect(replace).not.toHaveBeenCalled();
  await user.click(submit);
  await waitFor(() =>
    expect(replace).toHaveBeenCalledWith('/event/picnic-event')
  );
  expect(create).toHaveBeenLastCalledWith(
    expect.objectContaining({ category: 'GROUP', title: 'Picnic' })
  );
});

async function reachAddons(user: ReturnType<typeof userEvent.setup>) {
  await user.type(
    await screen.findByRole('textbox', { name: /Title/ }),
    'Picnic'
  );
  await user.click(await screen.findByRole('button', { name: 'Next' }));
  await user.click(
    await screen.findByRole('button', { name: 'Poll Attendees' })
  );
  await user.click(
    await screen.findByRole('button', { name: 'Choose poll dates' })
  );
  await user.click(await screen.findByRole('button', { name: 'Next' }));
  await user.click(await screen.findByRole('button', { name: /^Strict/ }));
  await user.click(await screen.findByRole('button', { name: 'Next' }));
}

it('uses the standard wizard and retains the group through back navigation and a failed submission', async () => {
  create.mockRejectedValueOnce(new Error('connection failed'));
  const user = userEvent.setup();
  render(<GroupCreateEventPage />);
  expect(screen.getByText('Picnic Group')).toBeVisible();
  expect(screen.queryByText('Event Visibility')).toBeNull();
  await reachAddons(user);
  const bringList = (await screen.findByText('Bring List')).closest(
    '[data-slot=card]'
  )!;
  await user.click(within(bringList as HTMLElement).getByRole('switch'));
  await user.click(await screen.findByRole('button', { name: /Add Item/ }));
  await user.type(
    screen.getByPlaceholderText('Item name (e.g. "Chips")'),
    'Chips'
  );
  await user.click(await screen.findByRole('button', { name: 'Add' }));
  await user.click(await screen.findByRole('button', { name: 'Back' }));
  await screen.findByRole('heading', { name: 'Permissions' });
  await user.click(await screen.findByRole('button', { name: 'Next' }));
  await user.click(await screen.findByRole('button', { name: 'Create Event' }));
  await waitFor(() => expect(toastError).toHaveBeenCalled());
  expect(replace).not.toHaveBeenCalled();
  await user.click(await screen.findByRole('button', { name: 'Create Event' }));
  expect(create).toHaveBeenCalledTimes(2);
  expect(create).toHaveBeenLastCalledWith(
    expect.objectContaining({
      groupId: 'picnic-group',
      title: 'Picnic',
      potentialDateTimeOptions: [
        { start: '2090-06-07T16:30:00.000Z', end: undefined },
        { start: '2090-06-08T16:30:00.000Z', end: undefined },
      ],
      permissions: {
        createPosts: 'MODERATOR',
        inviteMembers: 'ORGANIZER',
        viewAttendeeList: 'MODERATOR',
      },
      visibility: 'PRIVATE',
      addons: [
        {
          addonType: 'bring-list',
          config: {
            items: [{ id: expect.any(String), name: 'Chips', quantity: 1 }],
          },
        },
      ],
    })
  );
  await waitFor(() =>
    expect(replace).toHaveBeenCalledWith('/event/picnic-event')
  );
});

it.each([undefined, 'second-group' as Id<'groups'>])(
  'clears group-specific drafts when changing the destination to %s',
  async id => {
    const user = userEvent.setup();
    const { rerender } = render(
      <CreateWizard
        group={{ id: 'picnic-group' as Id<'groups'>, name: 'Picnic Group' }}
      />
    );
    await user.type(
      screen.getByRole('textbox', { name: /title/i }),
      'First draft'
    );
    rerender(
      <CreateWizard group={id ? { id, name: 'Another group' } : undefined} />
    );
    expect(screen.getByRole('textbox', { name: /title/i })).toHaveValue('');
    await reachAddons(user);
    await user.click(
      await screen.findByRole('button', { name: 'Create Event' })
    );
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0].groupId).toBe(id);
    expect(create.mock.calls[0][0].title).toBe('Picnic');
  }
);

it('waits for group sharing permission before showing the wizard', () => {
  useGroup.mockReturnValue(undefined);
  render(<GroupCreateEventPage />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading group');
  expect(screen.queryByRole('textbox', { name: /title/i })).toBeNull();
});
