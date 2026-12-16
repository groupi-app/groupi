import { test, expect } from '../../fixtures/base.fixture';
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
