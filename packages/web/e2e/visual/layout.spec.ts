import type { Locator } from '@playwright/test';
import { test, expect, waitForEventsLayout } from '../fixtures/base.fixture';
import { authenticateFixture } from '../helpers/fixture-auth';
import { SignInPage } from '../page-objects/sign-in.page';
import { measureClipping } from './clipping';

async function expectUnclipped(control: Locator, label: string) {
  await expect(control).toBeVisible();
  await control.page().evaluate(async () => {
    await document.fonts.ready;
  });

  // Geometry baselines contain booleans only, including for signed-in views.
  await expect
    .poll(() => control.evaluate(measureClipping), { message: label })
    .toEqual({ outsideViewport: false, clippedContent: false });
}

test('signed-out authentication controls fit', async ({ page }) => {
  const signIn = new SignInPage(page);
  await page.goto('/sign-in');
  await expectUnclipped(signIn.emailInput, 'Email field');
  await expectUnclipped(signIn.magicLinkButton, 'Continue with email');
});

test('synthetic Event creation, invitations, shared content and navigation fit', async ({
  page,
  baseURL,
  authenticatedUser,
  seeder,
}, testInfo) => {
  const personId = authenticatedUser.personId;
  if (!personId) throw new Error('Expected an onboarded synthetic user');

  await authenticateFixture(
    page,
    baseURL,
    authenticatedUser,
    seeder,
    '/events'
  );

  await waitForEventsLayout(page);
  // Measure the wizard once its controls and fonts are ready, even if
  // unrelated page assets are still loading.
  await page.goto('/create', { waitUntil: 'domcontentloaded' });
  await expectUnclipped(
    page.getByTestId('new-event-title'),
    'Event title field'
  );
  await expectUnclipped(
    page.getByTestId('new-event-next-button'),
    'Event wizard Next'
  );

  await page.goto('/settings/account');
  if (testInfo.project.use.isMobile) {
    const settingsBack = page.getByRole('link', {
      name: 'Settings',
      exact: true,
    });
    await expectUnclipped(settingsBack, 'Settings back link');
    await settingsBack.click();
    await expect(page).toHaveURL(/\/settings$/);
  }
  const inviteLists = page.getByRole('link', {
    name: 'Invite lists',
    exact: true,
  });
  await expectUnclipped(inviteLists, 'Invite lists navigation');
  await inviteLists.click();
  await expect(page).toHaveURL(/\/settings\/invite-lists$/);
  const createList = page.getByRole('button', {
    name: 'Create invite list',
    exact: true,
  });
  await expectUnclipped(createList, 'Create invite list');
  await createList.click();
  await expectUnclipped(
    page.getByLabel('List name', { exact: true }),
    'Invite list name field'
  );
  await expectUnclipped(
    page.getByLabel('Search by username', { exact: true }),
    'Invite list people search'
  );

  const { eventId } = await seeder.createEvent({
    creatorPersonId: personId,
    title: 'Synthetic layout Event',
  });
  await page.goto(`/event/${eventId}/invite`);
  await expectUnclipped(
    page.getByRole('button', { name: 'Invite', exact: true }),
    'Event invitation action'
  );

  const title = 'Synthetic shared discussion';
  const { postId } = await seeder.createPost({
    eventId,
    authorPersonId: personId,
    title,
    content:
      'A synthetic discussion with predictable content for layout review.',
  });
  await page.goto(`/event/${eventId}/post/${postId}`);
  await expectUnclipped(
    page.getByRole('heading', { name: title, exact: true }),
    'Shared post title'
  );
});
