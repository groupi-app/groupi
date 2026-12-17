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
  FixtureAuthError,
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

function annotateAuthHttpFailure(status: number) {
  const category =
    status === 401 || status === 403
      ? 'backend-auth'
      : status === 429
        ? 'backend-rate-limit'
        : status >= 500
          ? 'backend-http-server'
          : 'backend-http-other';
  test.info().annotations.push({
    type: 'suite-error-category',
    description: category,
  });
}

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
    async authenticate(
      destination: Parameters<typeof authenticateFixture>[4],
      path?: Parameters<typeof authenticateFixture>[5]
    ) {
      try {
        await authenticateFixture(
          page,
          origin,
          { ...identity, email },
          seeder,
          destination,
          path
        );
      } catch (error) {
        if (error instanceof FixtureAuthError) {
          test.info().annotations.push({
            type: 'suite-phase',
            description: `permissions-fixture-auth-${error.stage}`,
          });
          if (error.failure)
            test.info().annotations.push({
              type: 'suite-error-category',
              description: error.failure,
            });
          else if (error.status !== undefined)
            annotateAuthHttpFailure(error.status);
        }
        throw error;
      }
    },
    async convexClient(convexUrl: string) {
      const tokenResponse = await page.request.get(
        new URL('/api/auth/convex/token', origin).href,
        { maxRedirects: 0 }
      );
      if (!tokenResponse.ok()) {
        annotateAuthHttpFailure(tokenResponse.status());
        throw new Error('Could not authenticate the fixture Convex client.');
      }
      const { token } = await tokenResponse.json();
      if (typeof token !== 'string')
        throw new Error('Fixture Convex token is missing.');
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
  await owner.authenticate(settings);
  const title = owner.page.getByLabel('Title', { exact: true });
  await expect(title).toHaveValue('Fixture Event');
  const organizer = await owner.convexClient(fixtureAuthConfig(baseURL).api);

  phase('permissions-owner-save');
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

  // Release the Organizer's live subscriptions before signing in the Attendee.
  await owner.page.close();

  phase('permissions-attendee-settings');
  await attendee.authenticate(settings);
  await expect(
    attendee.page.getByRole('heading', { name: 'Settings unavailable' })
  ).toBeVisible();
  await expect(attendee.page.getByLabel('Title', { exact: true })).toHaveCount(
    0
  );
});

test('Organizer can open their private Group and an Attendee cannot', async ({
  baseURL,
  participants: { owner, attendee },
  seeder,
}, testInfo) => {
  const phase = (description: string) =>
    testInfo.annotations.push({ type: 'suite-phase', description });

  phase('permissions-auth');
  // This test covers Group access. Provision its links directly in the
  // isolated backend, then verify them through Better Auth in each context.
  await owner.authenticate('/events', 'fallback');
  await expect(
    owner.page
      .getByRole('main')
      .getByRole('link', { name: 'New Event', exact: true })
  ).toBeVisible();
  const { api: convexUrl, origin } = fixtureAuthConfig(baseURL);
  const organizer = await owner.convexClient(convexUrl);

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

  // Release the Organizer's live subscriptions before signing in the Attendee.
  await owner.page.close();

  phase('permissions-attendee-group-auth');
  await attendee.authenticate('/events', 'fallback');
  phase('permissions-attendee-group-ready');
  await expect(
    attendee.page
      .getByRole('main')
      .getByRole('link', { name: 'New Event', exact: true })
  ).toBeVisible();

  phase('permissions-attendee-group-api');
  const attendeeClient = await attendee.convexClient(convexUrl);
  const actor = await attendeeClient.query(
    api.users.queries.getCurrentUserData,
    {}
  );
  expect(actor?.person?._id).toBe(attendee.personId);
  const detail = await attendeeClient.query(api.groups.queries.getGroup, {
    groupId,
  });
  expect(detail).toBeNull();

  phase('permissions-attendee-group-navigation');
  const response = await attendee.page.goto(group, {
    waitUntil: 'domcontentloaded',
  });
  expect(response?.ok()).toBe(true);
  await expect(attendee.page).toHaveURL(new URL(group, origin).href);

  phase('permissions-attendee-group');
  const content = attendee.page.getByRole('main');
  const denialTitle = attendee.page.getByRole('heading', {
    name: 'Group unavailable',
    exact: true,
  });
  const denial = content.getByRole('alert').filter({ has: denialTitle });
  try {
    await expect(denial).toBeVisible();
  } catch (error) {
    if (attendee.page.url() !== new URL(group, origin).href)
      phase('permissions-attendee-group-navigation');
    else if (
      await content
        .getByRole('link', { name: 'Sign in or sign up to open Group' })
        .isVisible()
    )
      phase('permissions-attendee-group-signed-out');
    else if (
      await content
        .getByText(/^Loading(?: Group)?…$/)
        .first()
        .isVisible()
    )
      phase('permissions-attendee-group-loading');
    throw error;
  }
  await expect(attendee.page.getByText(groupName, { exact: true })).toHaveCount(
    0
  );
});
