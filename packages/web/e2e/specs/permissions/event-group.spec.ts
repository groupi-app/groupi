import { randomUUID } from 'node:crypto';
import { ConvexHttpClient } from 'convex/browser';
import { anyApi } from 'convex/server';
import type { api as generatedApi } from '../../../../../convex/_generated/api';
import type { Id } from '../../../../../convex/_generated/dataModel';
import type { Page } from '@playwright/test';
import { expect, test as base } from '../../fixtures/base.fixture';
import type { ConvexSeeder } from '../../helpers/convex-seeder';
import {
  authenticateFixture,
  fixtureAuthConfig,
} from '../../helpers/fixture-auth';

const api = anyApi as unknown as typeof generatedApi;

const test = base.extend<{
  participants: {
    owner: Awaited<ReturnType<typeof createParticipant>>;
    attendee: Awaited<ReturnType<typeof createParticipant>>;
  };
}>({
  participants: async ({ browser, baseURL, seeder }, provide) => {
    const { origin } = fixtureAuthConfig(baseURL);
    const ownerContext = await browser.newContext({ serviceWorkers: 'block' });
    try {
      const attendeeContext = await browser.newContext({
        serviceWorkers: 'block',
      });
      try {
        const [owner, attendee] = await Promise.all([
          createParticipant(
            await ownerContext.newPage(),
            origin,
            seeder,
            'owner'
          ),
          createParticipant(
            await attendeeContext.newPage(),
            origin,
            seeder,
            'guest'
          ),
        ]);
        await provide({ owner, attendee });
      } finally {
        await attendeeContext.close();
      }
    } finally {
      await ownerContext.close();
    }
  },
});

async function createParticipant(
  page: Page,
  origin: string,
  seeder: ConvexSeeder,
  role: 'owner' | 'guest'
) {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 16);
  const email = `${role}-${suffix}@example.invalid`;
  const identity = await seeder.createTestSession({
    name:
      role === 'owner'
        ? 'Permission journey Organizer'
        : 'Permission journey Attendee',
    username: `${role}_${suffix}`,
    email,
  });
  if (!identity.personId)
    throw new Error('The fixture account needs a profile.');

  return {
    page,
    personId: identity.personId as Id<'persons'>,
    authenticate: (destination: Parameters<typeof authenticateFixture>[4]) =>
      authenticateFixture(
        page,
        origin,
        { ...identity, email },
        seeder,
        destination
      ),
    async convexClient(convexUrl: string) {
      const tokenResponse = await page.request.get(
        new URL('/api/auth/convex/token', origin).href,
        { maxRedirects: 0 }
      );
      if (!tokenResponse.ok())
        throw new Error('Could not authenticate the Organizer Convex client.');
      const { token } = await tokenResponse.json();
      if (typeof token !== 'string')
        throw new Error('Organizer Convex token is missing.');
      const client = new ConvexHttpClient(convexUrl);
      client.setAuth(token);
      return client;
    },
  };
}

async function createEventWithAttendee(
  seeder: ConvexSeeder,
  organizerPersonId: Id<'persons'>,
  attendeePersonId: Id<'persons'>
) {
  const { eventId: fixtureEventId } = await seeder.createEvent({
    creatorPersonId: organizerPersonId,
    title: 'Fixture Event',
  });
  const eventId = fixtureEventId as Id<'events'>;
  await seeder.addMembership({ eventId, personId: attendeePersonId });
  return eventId;
}

test('Organizer saves an Event edit and an Attendee cannot open its settings', async ({
  baseURL,
  participants: { owner, attendee },
  seeder,
}, testInfo) => {
  const phase = (description: string) =>
    testInfo.annotations.push({ type: 'suite-phase', description });

  phase('permissions-entities');
  const eventId = await createEventWithAttendee(
    seeder,
    owner.personId,
    attendee.personId
  );

  phase('permissions-auth');
  const settings = `/event/${eventId}/settings/details` as const;
  await Promise.all([
    owner.authenticate(settings),
    attendee.authenticate(settings),
  ]);
  const organizer = await owner.convexClient(fixtureAuthConfig(baseURL).api);

  phase('permissions-attendee-settings');
  await expect(
    attendee.page.getByRole('heading', { name: 'Settings unavailable' })
  ).toBeVisible();
  await expect(attendee.page.getByLabel('Title', { exact: true })).toHaveCount(
    0
  );

  phase('permissions-owner-save');
  const title = owner.page.getByLabel('Title', { exact: true });
  await expect(title).toHaveValue('Fixture Event');
  await title.fill('Fixture Event renamed by Organizer');
  await owner.page
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await organizer.query(api.events.queries.getEventHeader, { eventId }))
          .event.title
    )
    .toBe('Fixture Event renamed by Organizer');

  phase('permissions-owner-reload');
  await owner.page.reload({ waitUntil: 'domcontentloaded' });
  await expect(title).toHaveValue('Fixture Event renamed by Organizer');
});

test('Organizer can open their private Group and an Attendee cannot', async ({
  baseURL,
  participants: { owner, attendee },
  seeder,
}, testInfo) => {
  const phase = (description: string) =>
    testInfo.annotations.push({ type: 'suite-phase', description });

  phase('permissions-auth');
  // Verify both fixture sessions on the established-user landing page before
  // navigating to the private Group to check access.
  await Promise.all([
    owner.authenticate('/events'),
    attendee.authenticate('/events'),
  ]);
  const organizer = await owner.convexClient(fixtureAuthConfig(baseURL).api);

  phase('permissions-entities');
  await createEventWithAttendee(seeder, owner.personId, attendee.personId);
  const groupName = 'Fixture private Group';
  const groupId = await organizer.mutation(api.groups.mutations.createGroup, {
    name: groupName,
  });
  const group = `/groups/${groupId}` as const;

  phase('permissions-owner-group');
  await owner.page.goto(group, { waitUntil: 'domcontentloaded' });
  await expect(
    owner.page.getByRole('heading', { name: groupName, exact: true })
  ).toBeVisible();

  phase('permissions-attendee-group');
  await attendee.page.goto(group, { waitUntil: 'domcontentloaded' });
  await expect(
    attendee.page.getByRole('alert').filter({ hasText: 'Group unavailable' })
  ).toBeVisible();
  await expect(
    attendee.page.getByRole('heading', { name: groupName, exact: true })
  ).toHaveCount(0);
});
