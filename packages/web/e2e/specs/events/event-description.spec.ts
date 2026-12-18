import { test, expect } from '../../fixtures/base.fixture';

test('shows line breaks and blank lines in a saved event description', async ({
  authenticatedPage,
  authenticatedUser,
  seeder,
}, testInfo) => {
  test.setTimeout(60_000);
  const phase = (description: string) =>
    testInfo.annotations.push({ type: 'suite-phase', description });
  phase('setup');
  const description = 'Bring a snack.\nDoors open at 6.\n\nSee you there!';
  const personId = authenticatedUser.personId;
  if (!personId) throw new Error('The event fixture needs an onboarded user.');

  const title = 'Multiline description test';
  const { eventId } = await seeder.createEvent({
    creatorPersonId: personId,
    title,
    description,
    chosenDateTime: Date.now() + 86_400_000,
  });

  phase('description-open');
  await authenticatedPage.goto(`/event/${eventId}`, {
    waitUntil: 'domcontentloaded',
  });
  // The client renders a skeleton until both header and membership data resolve.
  await expect(
    authenticatedPage.getByRole('heading', { name: title, exact: true })
  ).toBeVisible({ timeout: 30_000 });

  const rendered = authenticatedPage.getByTestId('event-description');
  await expect(rendered).toBeVisible();
  phase('description-whitespace');
  await expect(rendered).toHaveCSS('white-space', 'pre-wrap');
  expect(await rendered.innerText()).toBe(description);
});
