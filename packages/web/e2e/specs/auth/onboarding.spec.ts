import {
  test,
  expect,
  generateTestUsername,
} from '../../fixtures/base.fixture';

/**
 * Onboarding E2E tests.
 *
 * Tests:
 * - Profile setup flow
 * - Form validation
 * - Completion and redirect
 *
 * Note: These tests use unonboardedPage fixture which creates users
 * without person records, so they need to complete onboarding.
 */

test.describe('Onboarding', () => {
  test('displays onboarding form for new users', async ({
    unonboardedPage,
  }) => {
    // Navigate to onboarding
    await unonboardedPage.goto('/onboarding');

    // Wait for page to load
    const usernameInput = unonboardedPage.locator('#username');

    // At least username should be visible for onboarding
    await expect(usernameInput).toBeVisible({ timeout: 10000 });
  });

  test('completes onboarding with valid profile data', async ({
    unonboardedPage,
  }) => {
    // Navigate to onboarding
    await unonboardedPage.goto('/onboarding');

    // Create onboarding page object
    const { OnboardingPage } = await import(
      '../../page-objects/onboarding.page'
    );
    const page = new OnboardingPage(unonboardedPage);

    const username = generateTestUsername('onboard');
    const name = 'E2E Onboarding Test User';
    const bio = 'Testing the onboarding flow';

    // Wait for form to load
    await expect(page.usernameInput).toBeVisible({ timeout: 10000 });

    // Fill profile
    await page.fillProfile({
      username,
      name,
      bio,
    });

    // Verify form values
    const values = await page.getFormValues();
    expect(values.username).toBe(username);

    // Complete onboarding
    await page.continueButton.click();

    // Should redirect to events page
    await unonboardedPage.waitForURL(/\/events/, { timeout: 15000 });
    expect(unonboardedPage.url()).toContain('/events');
  });

  test('validates username requirements', async ({ unonboardedPage }) => {
    await unonboardedPage.goto('/onboarding');

    const usernameInput = unonboardedPage.locator('#username');
    await expect(usernameInput).toBeVisible({ timeout: 10000 });

    await usernameInput.fill('ab');
    await expect(
      unonboardedPage.getByText(/username must be.*3/i)
    ).toBeVisible();
    await expect(
      unonboardedPage.getByRole('button', { name: /complete setup/i })
    ).toBeDisabled();
  });

  test('prevents duplicate usernames', async ({ unonboardedPage, seeder }) => {
    // Create an existing user with a known username
    const existingUsername = generateTestUsername('existing');
    await seeder.createTestSession({
      email: `${existingUsername}@test.groupi.gg`,
      username: existingUsername,
      name: 'Existing User',
    });

    await unonboardedPage.goto('/onboarding');

    const usernameInput = unonboardedPage.locator('#username');
    await expect(usernameInput).toBeVisible({ timeout: 10000 });
    await usernameInput.fill(existingUsername);

    await expect(
      unonboardedPage.getByText(/username is already taken/i)
    ).toBeVisible();
    await expect(
      unonboardedPage.getByRole('button', { name: /complete setup/i })
    ).toBeDisabled();
  });

  test('allows skipping optional fields', async ({ unonboardedPage }) => {
    await unonboardedPage.goto('/onboarding');

    const usernameInput = unonboardedPage.locator('#username');
    await expect(usernameInput).toBeVisible({ timeout: 10000 });

    const username = generateTestUsername('skip-optional');

    // Fill only required field (username)
    await usernameInput.fill(username);

    // Continue button should be enabled
    const continueButton = unonboardedPage.getByRole('button', {
      name: /complete setup/i,
    });

    await expect(continueButton).toBeEnabled();
  });

  test('preserves form data on validation error', async ({
    unonboardedPage,
  }) => {
    await unonboardedPage.goto('/onboarding');

    const usernameInput = unonboardedPage.locator('#username');
    await expect(usernameInput).toBeVisible({ timeout: 10000 });

    const nameInput = unonboardedPage.locator('#displayName');

    await nameInput.fill('Name to preserve');
    await usernameInput.fill('a');
    await expect(
      unonboardedPage.getByText(/username must be.*3/i)
    ).toBeVisible();
    await expect(nameInput).toHaveValue('Name to preserve');
  });
});
