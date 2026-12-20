import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { act, type ReactNode } from 'react';
import { router } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CreateEventProvider,
  type FormState,
} from '@/context/create-event-context';

const mocks = vi.hoisted(() => ({
  formState: {} as FormState,
  createEvent: vi.fn(),
  uploadFile: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('../../../hooks/use-events', () => ({
  useCreateEvent: () => mocks.createEvent,
}));
vi.mock('../../../hooks/use-file-upload', () => ({
  useFileUpload: () => ({ uploadFile: mocks.uploadFile, isUploading: false }),
}));
vi.mock('../../ui/text', () => ({ Text: 'Text' }));
vi.mock('../../ui/button', () => ({ Button: 'Button' }));
vi.mock('uniwind', () => ({ useCSSVariable: () => '#123456' }));
vi.mock('@groupi/shared/platform', () => ({
  toast: { error: mocks.toastError, success: mocks.toastSuccess },
}));

import { ReviewStep } from '../review-step';

const require = createRequire(import.meta.url);
type Mounted = {
  root: {
    findByProps: (props: Record<string, unknown>) => {
      props: { onPress: () => Promise<void> };
    };
  };
  unmount: () => void;
};
const renderer = require(
  require.resolve('react-test-renderer', {
    paths: [
      dirname(require.resolve('@testing-library/react-native/package.json')),
    ],
  })
) as { create: (element: ReactNode) => Mounted };

function createFormState(overrides: Partial<FormState> = {}): FormState {
  return {
    title: '  Launch Party  ',
    description: '  Bring a friend  ',
    location: '  Community Hall  ',
    visibility: 'FRIENDS',
    dateType: 'single',
    singleDate: new Date('2030-06-15T14:00:00Z'),
    singleEndDate: new Date('2030-06-15T16:00:00Z'),
    hasEndTime: true,
    dateOptions: [],
    imageUri: null,
    imageFile: null,
    imageFocalPoint: null,
    addonConfigs: { reminders: { reminderOffset: '1_HOUR' } },
    permissions: {
      createPosts: 'EVERYONE',
      inviteMembers: 'MODERATOR',
      viewAttendeeList: 'EVERYONE',
    },
    ...overrides,
  };
}

async function submitReview() {
  let tree!: Mounted;
  await act(async () => {
    tree = renderer.create(
      <CreateEventProvider initialState={mocks.formState}>
        <ReviewStep onBack={vi.fn()} />
      </CreateEventProvider>
    );
  });
  try {
    const createButton = tree.root.findByProps({ children: 'Create Event' });
    await act(async () => createButton.props.onPress());
  } finally {
    await act(async () => tree.unmount());
  }
}

describe('create event payload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Date, 'now').mockReturnValue(
      new Date('2029-06-15T14:00:00Z').getTime()
    );
    mocks.createEvent.mockResolvedValue({ eventId: 'event-456' });
    mocks.uploadFile.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes a single-date form and persists the creator timezone in the mutation payload', async () => {
    const resolvedOptions = Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      ...resolvedOptions,
      timeZone: 'Pacific/Auckland',
    });
    mocks.formState = createFormState();

    await submitReview();

    expect(mocks.createEvent).toHaveBeenCalledWith({
      title: 'Launch Party',
      timezone: 'Pacific/Auckland',
      description: 'Bring a friend',
      location: 'Community Hall',
      visibility: 'FRIENDS',
      imageStorageId: undefined,
      imageFocalPoint: undefined,
      permissions: mocks.formState.permissions,
      addons: [
        { addonType: 'reminders', config: { reminderOffset: '1_HOUR' } },
      ],
      chosenDateTime: '2030-06-15T14:00:00.000Z',
      chosenEndDateTime: '2030-06-15T16:00:00.000Z',
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Event created!');
    expect(router.replace).toHaveBeenCalledWith('/event/event-456');
  });

  it('maps multi-date options and omits blank optional fields', async () => {
    mocks.formState = createFormState({
      description: '   ',
      location: '',
      dateType: 'multi',
      hasEndTime: false,
      addonConfigs: {},
      dateOptions: [
        {
          id: 'date-1',
          date: new Date('2030-07-01T18:00:00Z'),
          endDate: new Date('2030-07-01T20:00:00Z'),
        },
        { id: 'date-2', date: new Date('2030-07-02T18:00:00Z') },
      ],
    });

    await submitReview();

    expect(mocks.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        description: undefined,
        location: undefined,
        addons: [],
        potentialDateTimeOptions: [
          {
            start: '2030-07-01T18:00:00.000Z',
            end: '2030-07-01T20:00:00.000Z',
          },
          { start: '2030-07-02T18:00:00.000Z', end: undefined },
        ],
      })
    );
  });

  it('tags event images as cover uploads before creating the event', async () => {
    mocks.formState = createFormState({
      imageFile: {
        uri: 'file:///cover.png',
        filename: 'cover.png',
        mimeType: 'image/png',
      },
    });
    mocks.uploadFile.mockResolvedValue({ storageId: 'owned-cover' });
    await submitReview();
    expect(mocks.uploadFile).toHaveBeenCalledWith(
      'file:///cover.png',
      'cover.png',
      'image/png',
      'cover'
    );
    expect(mocks.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({ imageStorageId: 'owned-cover' })
    );
  });

  it('rejects a reminder that would be sent in the past', async () => {
    mocks.formState = createFormState({
      singleDate: new Date('2029-06-15T15:00:00Z'),
      addonConfigs: { reminders: { reminderOffset: '1_DAY' } },
    });

    await submitReview();

    expect(mocks.toastError).toHaveBeenCalledWith(
      'That reminder would be sent in the past. Choose a shorter reminder or update the event date.'
    );
    expect(mocks.createEvent).not.toHaveBeenCalled();
  });
});
