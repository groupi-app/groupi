import { describe, expect, it } from 'vitest';
import { api } from '../_generated/api';
import { createTestInstance, TestScenarios } from './test_helpers';

const selection = {
  location: 'Boston Public Library, Boylston Street, Boston, MA, USA',
  locationPlace: { placeId: 'library-place-id' },
};

async function createEventAtLibrary() {
  const t = createTestInstance();
  const { auth } = await TestScenarios.simpleUser(t);
  const { eventId } = await auth.mutation(api.events.mutations.createEvent, {
    title: 'Reading group',
    ...selection,
  });
  return { auth, eventId };
}

describe('Event location selection', () => {
  it('makes the selected place available in the event header after creation and replacement', async () => {
    const { auth, eventId } = await createEventAtLibrary();
    const header = await auth.query(api.events.queries.getEventHeader, {
      eventId,
    });
    expect(header.event).toMatchObject(selection);

    const replacement = {
      location: 'Central Square Branch Library, Cambridge, MA, USA',
      locationPlace: { placeId: 'central-square-place-id' },
    };
    await auth.mutation(api.events.mutations.updateEvent, {
      eventId,
      ...replacement,
    });
    const updated = await auth.query(api.events.queries.getEventHeader, {
      eventId,
    });
    expect(updated.event).toMatchObject(replacement);
  });

  it('preserves the place when older clients omit or resubmit the existing location', async () => {
    const { auth, eventId } = await createEventAtLibrary();
    await auth.mutation(api.events.mutations.updateEvent, {
      eventId,
      title: 'Book club',
    });
    const { event } = await auth.mutation(api.events.mutations.updateEvent, {
      eventId,
      location: '  ' + selection.location + '  ',
    });
    expect(event).toMatchObject(selection);
  });

  it.each(['New meeting room', ''])(
    'clears a stale place when a text-only edit changes the location to "%s"',
    async location => {
      const { auth, eventId } = await createEventAtLibrary();
      const { event } = await auth.mutation(api.events.mutations.updateEvent, {
        eventId,
        location,
      });
      expect(event?.location).toBe(location);
      expect(event?.locationPlace).toBeUndefined();
    }
  );

  it('allows explicit removal of a selection while keeping its text', async () => {
    const { auth, eventId } = await createEventAtLibrary();
    const { event } = await auth.mutation(api.events.mutations.updateEvent, {
      eventId,
      locationPlace: null,
    });
    expect(event?.location).toBe(selection.location);
    expect(event?.locationPlace).toBeUndefined();
  });

  it('rejects a blank place ID or a place without a location', async () => {
    const t = createTestInstance();
    const { auth } = await TestScenarios.simpleUser(t);
    await expect(
      auth.mutation(api.events.mutations.createEvent, {
        title: 'Reading group',
        location: selection.location,
        locationPlace: { placeId: '  ' },
      })
    ).rejects.toThrow('A Google place ID cannot be empty');
    await expect(
      auth.mutation(api.events.mutations.createEvent, {
        title: 'Reading group',
        locationPlace: selection.locationPlace,
      })
    ).rejects.toThrow('A Google place ID requires an event location');
  });

  it('rejects an update that sets a place ID without its accompanying text', async () => {
    const { auth, eventId } = await createEventAtLibrary();
    await expect(
      auth.mutation(api.events.mutations.updateEvent, {
        eventId,
        locationPlace: { placeId: 'other-place-id' },
      })
    ).rejects.toThrow('A Google place ID requires an event location');
    const header = await auth.query(api.events.queries.getEventHeader, {
      eventId,
    });
    expect(header.event).toMatchObject(selection);
  });
});
