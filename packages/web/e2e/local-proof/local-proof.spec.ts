import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/base.fixture';
import {
  authenticateFixture,
  fixtureAuthConfig,
} from '../helpers/fixture-auth';
import { OnboardingPage } from '../page-objects/onboarding.page';
import { SignInPage } from '../page-objects/sign-in.page';

async function sessionId(page: Page, origin: string) {
  const response = await page.request.get(
    new URL('/api/auth/get-session', origin).href,
    {
      maxRedirects: 0,
    }
  );
  if (!response.ok())
    throw new Error(
      'Browser session check failed with HTTP status ' + response.status()
    );
  const session = (await response.json()).session;
  if (typeof session?.id === 'string' && session.id) return session.id;
  throw new Error('Browser session identity is unavailable');
}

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
  console.log('GROUPI_PROOF_STEP_AUTH');
  const auth = new SignInPage(page);
  await page.goto('/sign-in');
  await auth.emailInput.fill('local-proof@test.groupi.gg');
  await auth.magicLinkButton.focus();
  await expect(auth.magicLinkButton).toBeFocused();
  await auth.magicLinkButton.press('Enter');
  await expect(page.getByText(/sign-in link sent/i).first()).toBeVisible();

  console.log('GROUPI_PROOF_STEP_ONBOARDING');
  const onboarding = new OnboardingPage(creator);
  await creator.goto('/onboarding');
  await onboarding.fillProfile({ username: 'localproof', name: 'Local Proof' });
  await onboarding.continueButton.click();
  await expect(creator).toHaveURL(new URL('/events', origin).href);

  const scenario = process.env.GROUPI_LOCAL_PROOF;
  if (scenario === 'backend-failure' || scenario === 'cancelled') {
    console.log('GROUPI_PROOF_READY_FOR_DRILL');
    await expect
      .poll(
        async () => {
          try {
            const response = await creator.request.get(
              'http://localhost:3211/api/v2/health',
              { timeout: 1000 }
            );
            return response.ok();
          } catch {
            return false;
          }
        },
        { timeout: 45_000 }
      )
      .toBe(false);
    throw new Error('Observed isolated backend outage');
  }

  if (process.env.GROUPI_LOCAL_PROOF === 'application-failure') {
    throw new Error('Induced browser proof failure');
  }

  console.log('GROUPI_PROOF_STEP_CREATE');
  await creator.goto('/create');
  await creator.getByTestId('new-event-title').fill('Local proof Event');
  await creator.getByTestId('new-event-next-button').click();
  await creator.getByTestId('single-date-button').click();
  console.log('GROUPI_PROOF_STEP_CREATE_DATE');
  await expect(
    creator.getByRole('heading', { name: 'Event Date/Time', exact: true })
  ).toBeVisible();
  // Use a specific day in the next month. Match only month and day so locale
  // punctuation and the calendar's ordinal suffix do not affect discovery.
  const today = new Date();
  const futureDate = new Date(today.getFullYear(), today.getMonth() + 1, 15);
  const dayLabel = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
  }).format(futureDate);
  await creator.getByRole('button', { name: /next month/i }).click();
  await creator
    .getByRole('button', { name: new RegExp(dayLabel, 'i') })
    .click();
  await creator.getByLabel('Time', { exact: true }).fill('18:00');
  await creator.getByTestId('new-event-next-button').click();

  console.log('GROUPI_PROOF_STEP_CREATE_PERMISSIONS');
  await expect(
    creator.getByRole('heading', { name: 'Permissions', exact: true })
  ).toBeVisible();
  await creator.getByRole('button', { name: 'Next', exact: true }).click();

  console.log('GROUPI_PROOF_STEP_CREATE_ADDONS');
  await expect(
    creator.getByRole('heading', { name: 'Add-ons', exact: true })
  ).toBeVisible();
  await creator
    .getByRole('button', { name: 'Create Event', exact: true })
    .click();
  await expect(creator).toHaveURL(/\/event\/[^/?#]+$/);
  const event = creator.url();
  await expect(creator.getByTestId('event-title')).toHaveText(
    'Local proof Event'
  );

  console.log('GROUPI_PROOF_STEP_SYNC');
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
    if (
      (await sessionId(observer, origin)) === (await sessionId(creator, origin))
    ) {
      throw new Error('The observer did not establish an independent session');
    }
    await observer.goto(event);
    await expect(observer.getByTestId('event-title')).toHaveText(
      'Local proof Event'
    );
    await creator.goto(event + '/settings/details');
    await creator
      .getByLabel('Title', { exact: true })
      .fill('Updated local proof Event');
    await creator
      .getByRole('button', { name: 'Save changes', exact: true })
      .click();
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

  console.log('GROUPI_PROOF_STEP_INVITE');
  await creator.goto(event + '/invite');
  await creator.getByRole('button', { name: 'Invite', exact: true }).click();
  const invite = creator.getByRole('dialog', {
    name: 'Invite People',
    exact: true,
  });
  await invite.getByRole('tab', { name: 'Email', exact: true }).click();
  await invite
    .locator('#manual-email')
    .fill('local-proof-invite@test.groupi.gg');
  await invite.getByRole('button', { name: 'Add to list' }).click();
  await invite.getByRole('button', { name: 'Send (1)', exact: true }).click();
  await expect(invite.getByText('Sent', { exact: true })).toBeVisible();
});
