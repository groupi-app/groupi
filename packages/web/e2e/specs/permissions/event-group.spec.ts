import { randomUUID } from 'node:crypto';
import { ConvexHttpClient } from 'convex/browser';
import { anyApi } from 'convex/server';
import type { api as generatedApi } from '../../../../../convex/_generated/api';
import type { Id } from '../../../../../convex/_generated/dataModel';
import { expect, test } from '../../fixtures/base.fixture';
import {
  authenticateFixture,
  fixtureAuthConfig,
} from '../../helpers/fixture-auth';

const api = anyApi as unknown as typeof generatedApi;

test('Organizer saves an Event edit and an Attendee cannot open its settings or the Organizer’s Group', async ({
  browser,
  baseURL,
  seeder,
}, testInfo) => {
  const phase = (description: string) =>
    testInfo.annotations.push({ type: 'suite-phase', description });
  phase('setup');
  const { origin, api: convexUrl } = fixtureAuthConfig(baseURL);
  const ownerContext = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const attendeeContext = await browser.newContext({
      serviceWorkers: 'block',
    });
    try {
      const [ownerPage, attendeePage] = await Promise.all([
        ownerContext.newPage(),
        attendeeContext.newPage(),
      ]);
      const suffix = randomUUID().replaceAll('-', '').slice(0, 16);
      const ownerInput = {
        name: 'Permission journey Organizer',
        username: `owner_${suffix}`,
        email: `owner-${suffix}@example.invalid`,
      };
      const attendeeInput = {
        name: 'Permission journey Attendee',
        username: `guest_${suffix}`,
        email: `guest-${suffix}@example.invalid`,
      };
      phase('permissions-auth');
      const owner = await seeder.createTestSession(ownerInput);
      const attendee = await seeder.createTestSession(attendeeInput);
      await authenticateFixture(
        ownerPage,
        origin,
        { ...owner, email: ownerInput.email },
        seeder,
        '/events'
      );
      await authenticateFixture(
        attendeePage,
        origin,
        { ...attendee, email: attendeeInput.email },
        seeder,
        '/events'
      );
      if (!owner.personId || !attendee.personId)
        throw new Error('Both fixture accounts need a profile.');
      phase('permissions-entities');
      const { eventId: fixtureEventId } = await seeder.createEvent({
        creatorPersonId: owner.personId,
        title: 'Fixture Event',
      });
      const eventId = fixtureEventId as Id<'events'>;
      await seeder.addMembership({ eventId, personId: attendee.personId });

      const tokenResponse = await ownerPage.request.get(
        new URL('/api/auth/convex/token', origin).href,
        { maxRedirects: 0 }
      );
      if (!tokenResponse.ok())
        throw new Error('Could not authenticate the Organizer Convex client.');
      const { token } = await tokenResponse.json();
      if (typeof token !== 'string')
        throw new Error('Organizer Convex token is missing.');
      const organizer = new ConvexHttpClient(convexUrl);
      organizer.setAuth(token);
      const groupName = 'Fixture private Group';
      const groupId = await organizer.mutation(
        api.groups.mutations.createGroup,
        { name: groupName }
      );

      phase('permissions-owner-save');
      const settings = `/event/${eventId}/settings/details`;
      await ownerPage.goto(settings);
      const title = ownerPage.getByLabel('Title', { exact: true });
      await expect(title).toHaveValue('Fixture Event');
      await title.fill('Fixture Event renamed by Organizer');
      await ownerPage
        .getByRole('button', { name: 'Save changes', exact: true })
        .click();
      await expect
        .poll(
          async () =>
            (
              await organizer.query(api.events.queries.getEventHeader, {
                eventId,
              })
            ).event.title
        )
        .toBe('Fixture Event renamed by Organizer');
      phase('permissions-owner-reload');
      await ownerPage.reload();
      await expect(title).toHaveValue('Fixture Event renamed by Organizer');

      phase('permissions-attendee-settings');
      await attendeePage.goto(settings);
      await expect(
        attendeePage.getByRole('heading', { name: 'Settings unavailable' })
      ).toBeVisible();
      await expect(
        attendeePage.getByLabel('Title', { exact: true })
      ).toHaveCount(0);

      phase('permissions-owner-group');
      const group = `/groups/${groupId}`;
      await ownerPage.goto(group);
      await expect(
        ownerPage.getByRole('heading', { name: groupName, exact: true })
      ).toBeVisible();
      phase('permissions-attendee-group');
      await attendeePage.goto(group);
      await expect(
        attendeePage.getByRole('alert').filter({ hasText: 'Group unavailable' })
      ).toBeVisible();
      await expect(
        attendeePage.getByRole('heading', { name: groupName, exact: true })
      ).toHaveCount(0);
    } finally {
      await attendeeContext.close();
    }
  } finally {
    await ownerContext.close();
  }
});
