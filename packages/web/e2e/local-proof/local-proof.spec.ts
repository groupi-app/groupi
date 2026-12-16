import { test, expect } from '../fixtures/base.fixture';
import {
  authenticateFixture,
  fixtureAuthConfig,
} from '../helpers/fixture-auth';
import { OnboardingPage } from '../page-objects/onboarding.page';
import { SignInPage } from '../page-objects/sign-in.page';

test('onboards, captures sign-in email, and synchronizes a persisted Event edit', async ({
  unonboardedPage: creator,
  unonboardedUser,
  browser,
  page,
  baseURL,
  seeder,
}) => {
  test.setTimeout(120_000);
  const { origin } = fixtureAuthConfig(baseURL);
  const auth = new SignInPage(page);
  await page.goto('/sign-in');
  await auth.emailInput.fill('local-proof@test.groupi.gg');
  await auth.magicLinkButton.focus();
  await expect(auth.magicLinkButton).toBeFocused();
  await auth.magicLinkButton.press('Enter');
  await expect(page.getByText(/sign-in link sent/i).first()).toBeVisible();

  const onboarding = new OnboardingPage(creator);
  await creator.goto('/onboarding');
  await onboarding.fillProfile({ username: 'localproof', name: 'Local Proof' });
  await onboarding.continueButton.click();
  await expect(creator).toHaveURL(new URL('/events', origin).href);

  if (process.env.GROUPI_LOCAL_PROOF === 'application-failure') {
    throw new Error('Induced browser proof failure');
  }

  await creator.goto('/create');
  await creator.getByTestId('new-event-title').fill('Local proof Event');
  await creator.getByTestId('new-event-next-button').click();
  await creator.getByTestId('single-date-button').click();
  // Pick a future date from the next month to avoid midnight and month-end races.
  await creator.getByRole('button', { name: /next month/i }).click();
  await creator
    .getByRole('grid')
    .getByRole('button', { name: /[a-z]+ 15th?,/i })
    .click();
  await creator.getByLabel('Time', { exact: true }).fill('15:00');
  await creator.getByTestId('new-event-next-button').click();
  await expect(
    creator.getByRole('heading', { name: 'Permissions' })
  ).toBeVisible();
  await creator.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(creator.getByRole('heading', { name: 'Add-ons' })).toBeVisible();
  await creator.getByTestId('create-event-button').click();
  await expect(creator).toHaveURL(/\/event\/[^/]+$/);
  const event = creator.url();
  await expect(creator.getByTestId('event-title')).toHaveText(
    'Local proof Event'
  );

  const observerContext = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const observer = await observerContext.newPage();
    await authenticateFixture(
      observer,
      baseURL,
      unonboardedUser,
      seeder,
      '/events'
    );
    await observer.goto(event);
    await expect(observer.getByTestId('event-title')).toHaveText(
      'Local proof Event'
    );
    await creator.goto(event + '/edit');
    await creator.getByLabel('Event Title').fill('Updated local proof Event');
    await creator.getByRole('button', { name: 'Save Changes' }).click();
    await expect(observer.getByTestId('event-title')).toHaveText(
      'Updated local proof Event'
    );
    await observer.reload();
    await expect(observer.getByTestId('event-title')).toHaveText(
      'Updated local proof Event'
    );
  } finally {
    await observerContext.close();
  }
});
