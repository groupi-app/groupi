import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConvexError } from 'convex/values';
import { beforeEach, expect, it, vi } from 'vitest';
import GroupCreateEventPage from '@/app/(newEvent)/create/group/[groupId]/page';
import { CreateWizard } from '@/app/(newEvent)/create/components/create-wizard';

const { create, useGroup, replace, push, toastError } = vi.hoisted(() => ({
  create: vi.fn(),
  useGroup: vi.fn(),
  replace: vi.fn(),
  push: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock('convex/react', async importOriginal => ({
  ...(await importOriginal<typeof import('convex/react')>()),
  useMutation: () => create,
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
vi.mock('@/features/addons/creation', () => ({
  getCreationAddons: () => [],
  serializeAddonConfigs: () => [],
  CreateWizardTemplatePicker: () => null,
}));
vi.mock('sonner', () => ({
  toast: { error: toastError, success: vi.fn() },
}));

beforeEach(() => {
  vi.clearAllMocks();
  useGroup.mockReturnValue({ name: 'Picnic Group', canShareEvents: true });
  create.mockResolvedValue({ eventId: 'picnic-event' });
});

async function advanceToGroupFormSubmission() {
  const user = userEvent.setup();
  render(<GroupCreateEventPage />);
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
