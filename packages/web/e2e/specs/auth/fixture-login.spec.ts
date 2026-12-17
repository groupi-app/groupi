import {
  test,
  expect,
  generateTestUsername,
} from '../../fixtures/base.fixture';
import { authenticateFixture } from '../../helpers/fixture-auth';

for (const path of ['primary', 'fallback'] as const) {
  test(`${path} login opens Events for an established user`, async ({
    page,
    baseURL,
    authenticatedUser,
    seeder,
  }) => {
    await authenticateFixture(
      page,
      baseURL,
      authenticatedUser,
      seeder,
      '/events',
      path
    );
    await expect(page).toHaveURL(new URL('/events', baseURL).href);
  });

  test(`${path} login opens onboarding for a new user`, async ({
    page,
    baseURL,
    unonboardedUser,
    seeder,
  }) => {
    await authenticateFixture(
      page,
      baseURL,
      unonboardedUser,
      seeder,
      '/onboarding',
      path
    );
    await expect(page.locator('#username')).toBeVisible();
  });
}

test('switches between synthetic accounts and signs out', async ({
  page,
  baseURL,
  authenticatedUser,
  unonboardedUser,
  seeder,
}, testInfo) => {
  // Two fixture sign-ins, onboarding, account switching, and sign-out share
  // this budget with the final return to the sign-in form.
  testInfo.setTimeout(90_000);

  const phase = (description: string) =>
    testInfo.annotations.push({ type: 'suite-phase', description });
  phase('setup');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await authenticateFixture(
    page,
    baseURL,
    authenticatedUser,
    seeder,
    '/events'
  );
  phase('account-add');
  const profile = page.getByTestId('profile-dropdown').getByRole('button');
  await profile.click();
  await page.getByRole('button', { name: 'Switch Account' }).click();
  await page.getByRole('button', { name: 'Add another account' }).click();
  await expect(page).toHaveURL(/\/sign-in\?mode=add-account$/);

  await authenticateFixture(
    page,
    baseURL,
    unonboardedUser,
    seeder,
    '/onboarding'
  );
  phase('account-onboard');
  const username = generateTestUsername('switcher');
  await page.locator('#username').fill(username);
  await page
    .getByRole('button', { name: 'Complete Setup', exact: true })
    .click();
  await expect(page).toHaveURL(/\/events$/);

  phase('account-switch');
  await profile.click();
  await expect(page.getByText(`@${username}`, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Switch Account' }).click();
  await page
    .getByRole('button')
    .filter({
      has: page.getByText(authenticatedUser.email, { exact: true }),
    })
    .click();
  await expect(
    page.getByText('Account Switched', { exact: true })
  ).toBeVisible();
  await expect
    .poll(async () => {
      const response = await page.request.get(
        new URL('/api/auth/get-session', baseURL).href
      );
      return (await response.json())?.user?.id === authenticatedUser.userId;
    })
    .toBe(true);
  phase('account-reload');
  await page.reload({ waitUntil: 'domcontentloaded' });

  phase('account-sign-out');
  await profile.click();
  const [signOut] = await Promise.all([
    page.waitForResponse(
      response =>
        response.url() === new URL('/api/auth/sign-out', baseURL).href &&
        response.request().method() === 'POST'
    ),
    page.getByRole('menuitem', { name: 'Sign Out' }).click(),
  ]);
  expect(signOut.ok()).toBe(true);
  await expect(page).toHaveURL(new URL('/', baseURL).href);
  phase('account-signed-out-session');
  const session = await page.request.get(
    new URL('/api/auth/get-session', baseURL).href
  );
  expect(session.ok()).toBe(true);
  expect((await session.json())?.user ?? null).toBeNull();
  phase('account-return-to-sign-in');
  await page
    .locator('section')
    .filter({
      has: page.getByRole('heading', {
        name: 'Spend less time planning and more time',
      }),
    })
    .getByRole('link', { name: 'Sign In', exact: true })
    .click();
  await expect(page).toHaveURL(new URL('/sign-in', baseURL).href);
  await expect(page.getByLabel('Email or username')).toBeVisible();
});
