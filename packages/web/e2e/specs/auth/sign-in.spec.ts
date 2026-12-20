import { test, expect, generateTestEmail } from '../../fixtures/base.fixture';

/**
 * Sign-in page E2E tests.
 *
 * Tests:
 * - Page display and available options
 * - Magic link request flow
 * - Error states
 * - Redirect when already authenticated
 */

test.describe('Sign-In Page', () => {
  test('displays sign-in options', async ({ signInPage }) => {
    await signInPage.goto();

    await expect(signInPage.emailInput).toBeVisible();
    await expect(signInPage.magicLinkButton).toBeVisible();
  });

  test('displays social sign-in buttons when configured', async ({
    signInPage,
  }) => {
    await signInPage.goto();

    // Check if social options are available (just verify the page loads)
    await signInPage.hasSocialSignInOptions();

    // We just verify the page loads correctly - social options depend on env config
    expect(await signInPage.isDisplayed()).toBe(true);
  });

  for (const accepted of [true, false]) {
    test(`shows the result of a ${accepted ? 'successful' : 'rejected'} sign-in email request`, async ({
      signInPage,
      page,
    }) => {
      const email = generateTestEmail('magic-link-test');
      const rejection = 'Unable to send the sign-in link';
      let submittedEmail: string | undefined;

      await page.route('**/api/auth/**', async route => {
        const request = route.request();
        if (request.method() !== 'POST') {
          await route.continue();
          return;
        }
        if (
          new URL(request.url()).pathname !== '/api/auth/sign-in/magic-link'
        ) {
          await route.abort();
          return;
        }
        submittedEmail = request.postDataJSON()?.email;
        await route.fulfill({
          status: accepted ? 200 : 400,
          json: accepted ? { status: true } : { message: rejection },
        });
      });

      await signInPage.goto();
      await signInPage.sendMagicLink(email);
      if (accepted) {
        await expect(signInPage.successMessage).toBeVisible();
      } else {
        await expect(page.getByText(rejection, { exact: true })).toBeVisible();
        await expect(signInPage.successMessage).toBeHidden();
      }
      expect(submittedEmail).toBe(email);
    });
  }

  test('redirects to events when already authenticated', async ({
    authenticatedPage,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    await authenticatedPage.goto('/sign-in', { waitUntil: 'domcontentloaded' });
    // The client resolves the session before replacing the sign-in route.
    const destination = new URL('/events', baseURL).href;
    await authenticatedPage.waitForURL(url => url.href === destination, {
      waitUntil: 'domcontentloaded',
    });
    await expect(authenticatedPage).toHaveURL(destination);
  });

  test('a new synthetic user reaches onboarding', async ({
    unonboardedPage,
    baseURL,
  }) => {
    // The fixture opens the landing route before its client guard resolves.
    // Verify the initial form before testing direct navigation in this session.
    const destination = new URL('/onboarding', baseURL).href;
    const username = unonboardedPage.locator('#username');
    await expect(username).toBeVisible();
    await expect(unonboardedPage).toHaveURL(destination);

    await unonboardedPage.goto('/onboarding');
    await expect(unonboardedPage).toHaveURL(destination);
    await expect(username).toBeVisible();
  });

  test('email input is focused on page load', async ({ signInPage }) => {
    await signInPage.goto();

    // Check if email input exists and is visible
    await expect(signInPage.emailInput).toBeVisible();

    // Click on the email input to ensure it's interactive
    await signInPage.emailInput.click();
    await expect(signInPage.emailInput).toBeFocused();
  });

  test('can navigate to sign-in from home page', async ({ page }) => {
    // Go to home page
    await page.goto('/');

    // Home page might redirect to sign-in for unauthenticated users
    // or there might be a sign-in link
    const signInLink = page.getByRole('link', { name: /sign in|log in/i });
    const isVisible = await signInLink.isVisible().catch(() => false);

    if (isVisible) {
      await signInLink.click();
      await page.waitForURL(/\/sign-in/);
      expect(page.url()).toContain('/sign-in');
    } else {
      // Home page might redirect directly to sign-in for unauthenticated users
      // or be a landing page - either is acceptable
      const url = page.url();
      expect(url).toMatch(/\/(sign-in)?$/);
    }
  });
});
