import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { CreateGroupEvent } from './create-group-event';

const { create, useGroup, replace } = vi.hoisted(() => ({
  create: vi.fn(),
  useGroup: vi.fn(),
  replace: vi.fn(),
}));
vi.mock('convex/react', () => ({ useMutation: () => create }));
vi.mock('@/hooks/convex/use-groups', () => ({ useGroup }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

const groupId = 'picnic-group' as Id<'groups'>;

beforeEach(() => {
  vi.clearAllMocks();
  useGroup.mockReturnValue({ name: 'Picnic Group', canShareEvents: true });
  create.mockResolvedValue({ eventId: 'picnic-event' });
});

it('creates an undated event for the group from the single page', async () => {
  const user = userEvent.setup();
  render(<CreateGroupEvent groupId={groupId} />);
  expect(screen.getByText('Picnic Group')).toBeVisible();
  await user.type(screen.getByLabelText('Event name'), ' Picnic ');
  await user.click(screen.getByRole('button', { name: 'Create event' }));
  expect(create).toHaveBeenCalledOnce();
  expect(create).toHaveBeenCalledWith({
    groupId,
    title: 'Picnic',
    timezone: expect.any(String),
    chosenDateTime: undefined,
    location: undefined,
    description: undefined,
  });
  await waitFor(() =>
    expect(replace).toHaveBeenCalledWith('/event/picnic-event')
  );
});

it('keeps the draft when saving fails and includes optional details on retry', async () => {
  create.mockRejectedValueOnce(new Error('connection failed'));
  const user = userEvent.setup();
  render(<CreateGroupEvent groupId={groupId} />);
  await user.type(screen.getByLabelText('Event name'), 'Picnic');
  const start = '2090-06-07T16:30';
  fireEvent.change(screen.getByLabelText('Date and time (optional)'), {
    target: { value: start },
  });
  await user.click(screen.getByText('Add location or description'));
  await user.type(screen.getByLabelText('Location'), 'Library');
  await user.click(screen.getByRole('button', { name: 'Create event' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not create'
  );
  expect(screen.getByLabelText('Event name')).toHaveValue('Picnic');
  await user.click(screen.getByRole('button', { name: 'Create event' }));
  expect(create).toHaveBeenCalledTimes(2);
  expect(create).toHaveBeenLastCalledWith(
    expect.objectContaining({
      groupId,
      chosenDateTime: new Date(start).toISOString(),
      location: 'Library',
    })
  );
  expect(replace).toHaveBeenCalledOnce();
});

it('does not show the form for a member who cannot share with this group', () => {
  useGroup.mockReturnValue({ name: 'Picnic Group', canShareEvents: false });
  render(<CreateGroupEvent groupId={groupId} />);
  expect(screen.getByRole('alert')).toHaveTextContent('permission');
  expect(screen.queryByRole('button', { name: 'Create event' })).toBeNull();
  expect(create).not.toHaveBeenCalled();
});
