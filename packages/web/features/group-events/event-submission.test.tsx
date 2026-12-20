import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import {
  FormProvider,
  useFormContext,
} from '@/app/(newEvent)/create/components/form-context';
import { NewEventAddons } from '@/app/(newEvent)/create/components/new-event-addons';

const { create, replace, uploadFile } = vi.hoisted(() => ({
  create: vi.fn(),
  replace: vi.fn(),
  uploadFile: vi.fn(),
}));
vi.mock('@/convex/_generated/api', async () => {
  const { anyApi } = await import('convex/server');
  return { api: anyApi };
});
vi.mock('convex/react', () => ({
  useMutation: () => create,
  useQuery: () => [],
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
vi.mock('@/context/global-user-context', () => ({
  useGlobalUser: () => ({ user: null, person: null, isLoading: false }),
}));
vi.mock('@/hooks/convex/use-file-upload', () => ({
  useFileUpload: () => ({ uploadFile }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const groupId = 'picnic-group' as Id<'groups'>;
const image = new File(['cover'], 'cover.png', { type: 'image/png' });

function DraftSetup() {
  const { setFormState } = useFormContext();
  return (
    <button
      onClick={() =>
        setFormState({
          title: 'Picnic',
          description: 'Bring snacks',
          location: 'Park',
          locationPlace: { placeId: 'park-id' },
          visibility: 'FRIENDS',
          dateType: 'single',
          singleDateTime: {
            startDateTime: '2090-06-07T16:30:00.000Z',
            endDateTime: '2090-06-07T18:30:00.000Z',
          },
          imageFile: image,
          imageFocalPoint: { x: 0.2, y: 0.4 },
          permissions: { inviteMembers: 'ORGANIZER' },
          addonConfigs: {
            'bring-list': {
              items: [{ id: 'chips', name: 'Chips', quantity: 2 }],
            },
          },
        })
      }
    >
      Prepare event
    </button>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  create.mockResolvedValue({ eventId: 'picnic-event' });
  uploadFile.mockResolvedValue({ storageId: 'cover-storage' });
});

it('submits a private independent event with its group, place, cover and add-ons', async () => {
  const user = userEvent.setup();
  render(
    <FormProvider>
      <DraftSetup />
      <NewEventAddons
        groupId={groupId}
        category='INDEPENDENT'
        onBack={vi.fn()}
      />
    </FormProvider>
  );
  await user.click(screen.getByRole('button', { name: 'Prepare event' }));
  await user.click(screen.getByRole('button', { name: 'Create Event' }));
  expect(uploadFile).toHaveBeenCalledWith(image, 'cover', expect.any(Function));
  expect(create.mock.calls[0][0]).not.toHaveProperty('category');
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({
      groupId,
      title: 'Picnic',
      description: 'Bring snacks',
      location: 'Park',
      locationPlace: { placeId: 'park-id' },
      visibility: 'PRIVATE',
      chosenDateTime: '2090-06-07T16:30:00.000Z',
      chosenEndDateTime: '2090-06-07T18:30:00.000Z',
      imageStorageId: 'cover-storage',
      imageFocalPoint: { x: 0.2, y: 0.4 },
      permissions: { inviteMembers: 'ORGANIZER' },
      addons: [
        {
          addonType: 'bring-list',
          config: { items: [{ id: 'chips', name: 'Chips', quantity: 2 }] },
        },
      ],
    })
  );
  await waitFor(() =>
    expect(replace).toHaveBeenCalledWith('/event/picnic-event')
  );
});
