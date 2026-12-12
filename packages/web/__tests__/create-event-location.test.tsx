import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FormProvider } from '@/app/(newEvent)/create/components/form-context';
import NewEventInfo from '@/app/(newEvent)/create/components/new-event-info';
import { NewEventAddons } from '@/app/(newEvent)/create/components/new-event-addons';

const createEvent = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/mutations/use-create-event', () => ({
  useCreateEvent: () => createEvent,
}));
vi.mock('@/hooks/convex/use-file-upload', () => ({
  useFileUpload: () => ({ uploadFile: vi.fn() }),
}));
vi.mock('@/components/event-image-upload', () => ({
  EventImageUpload: () => null,
}));
vi.mock('@/features/addons/creation', () => ({
  getCreationAddons: () => [],
  serializeAddonConfigs: () => [],
  CreateWizardTemplatePicker: () => null,
}));
vi.mock('@/env.mjs', () => ({ env: { NEXT_PUBLIC_GOOGLE_API_KEY: 'test' } }));
vi.mock('@react-google-maps/api', () => ({
  useLoadScript: () => ({ isLoaded: true }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  createEvent.mockReset();
});

function LocationSteps() {
  const [reviewing, setReviewing] = useState(false);
  return reviewing ? (
    <NewEventAddons onBack={() => setReviewing(false)} />
  ) : (
    <NewEventInfo onNext={() => setReviewing(true)} />
  );
}

it.each([false, true])(
  'submits the selection through the wizard (manually edited: %s)',
  async manuallyEdited => {
    const label = 'Boston Public Library, Boylston Street, Boston, MA, USA';
    const placeId = 'boston-library-id';
    vi.stubGlobal('google', {
      maps: {
        places: {
          AutocompleteService: class {
            getPlacePredictions(
              _request: unknown,
              respond: (data: unknown[], status: string) => void
            ) {
              respond([{ place_id: placeId, description: label }], 'OK');
            }
          },
        },
      },
    });
    createEvent.mockResolvedValue({ eventId: 'new-event' });

    render(
      <FormProvider>
        <LocationSteps />
      </FormProvider>
    );
    fireEvent.change(screen.getByPlaceholderText('Groupi Party!'), {
      target: { value: 'Library meetup' },
    });
    const location = await screen.findByRole('textbox', { name: 'Location' });
    fireEvent.change(location, { target: { value: 'Boston Public Library' } });
    fireEvent.click(await screen.findByRole('button', { name: label }));
    expect(location).toHaveValue(label);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    if (manuallyEdited) {
      fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
      const restoredLocation = await screen.findByRole('textbox', {
        name: 'Location',
      });
      expect(restoredLocation).toHaveValue(label);
      fireEvent.change(restoredLocation, { target: { value: 'My house' } });
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    }
    fireEvent.click(
      await screen.findByRole('button', { name: 'Create Event' })
    );
    await waitFor(() =>
      expect(createEvent).toHaveBeenLastCalledWith(
        expect.objectContaining({
          location: manuallyEdited ? 'My house' : label,
          locationPlace: manuallyEdited ? undefined : { placeId },
        })
      )
    );
  }
);
