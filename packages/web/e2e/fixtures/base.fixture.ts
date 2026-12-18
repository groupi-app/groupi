/* eslint-disable react-hooks/rules-of-hooks */
// The 'use' function below is a Playwright test fixture function, not a React hook

import { test as base, BrowserContext, Page } from '@playwright/test';
import { ConvexSeeder } from '../helpers/convex-seeder';
import {
  authenticateFixture,
  fixtureAuthConfig,
} from '../helpers/fixture-auth';
import { SignInPage } from '../page-objects/sign-in.page';
import { OnboardingPage } from '../page-objects/onboarding.page';
import { EventsPage } from '../page-objects/events.page';
import { CreateEventPage } from '../page-objects/create-event.page';
import { EventDetailPage } from '../page-objects/event-detail.page';
import { PostPage } from '../page-objects/post.page';
import { InvitePage } from '../page-objects/invite.page';

/**
 * Extended test fixtures for Groupi E2E tests.
 *
 * Provides:
 * - Page objects for each page
 * - Authentication helpers
 * - Data seeding utilities
 * - Auto-cleanup after each test
 */

// The session endpoint can succeed before the browser has authenticated its
// Convex connection. Events tabs mount inside the authenticated layout.
export async function waitForEventsLayout(page: Page) {
  await page.getByRole('tab', { name: /^Upcoming\b/ }).waitFor({
    state: 'visible',
    timeout: 20_000,
  });
}

// Types for authenticated user fixture
type AuthenticatedUser = {
  userId: string;
  personId: string | null;
  email: string;
};

// Extended test type with all fixtures
type GroupiFixtures = {
  // Helpers
  seeder: ConvexSeeder;

  // Page objects
  signInPage: SignInPage;
  onboardingPage: OnboardingPage;
  eventsPage: EventsPage;
  createEventPage: CreateEventPage;
  eventDetailPage: EventDetailPage;
  postPage: PostPage;
  invitePage: InvitePage;

  // Authenticated context
  authenticatedUser: AuthenticatedUser;
  authenticatedContext: BrowserContext;
  authenticatedPage: Page;

  // Unonboarded (new user) context - for onboarding tests
  unonboardedUser: AuthenticatedUser;
  unonboardedPage: Page;
};

async function createFixtureIdentity(
  seeder: ConvexSeeder,
  identity: Parameters<ConvexSeeder['createTestSession']>[0]
) {
  try {
    return await seeder.createTestSession(identity);
  } catch {
    throw new Error(
      'Could not seed the synthetic user. Verify isolated fixture access.'
    );
  }
}

/**
 * Extended test with Groupi-specific fixtures.
 */
export const test = base.extend<GroupiFixtures>({
  // Seeder - auto-cleanup after each test

  // Playwright parses fixture dependencies from this destructuring pattern.
  // eslint-disable-next-line no-empty-pattern
  seeder: async ({}, use, testInfo) => {
    const seeder = new ConvexSeeder();
    try {
      await use(seeder);
    } finally {
      const receipt = await seeder.cleanup();
      if (receipt)
        await testInfo.attach('fixture-cleanup', {
          body: JSON.stringify(receipt),
          contentType: 'application/json',
        });
    }
  },

  // Page objects
  signInPage: async ({ page }, use) => {
    await use(new SignInPage(page));
  },

  onboardingPage: async ({ page }, use) => {
    await use(new OnboardingPage(page));
  },

  eventsPage: async ({ page }, use) => {
    await use(new EventsPage(page));
  },

  createEventPage: async ({ page }, use) => {
    await use(new CreateEventPage(page));
  },

  eventDetailPage: async ({ page }, use) => {
    await use(new EventDetailPage(page));
  },

  postPage: async ({ page }, use) => {
    await use(new PostPage(page));
  },

  invitePage: async ({ page }, use) => {
    await use(new InvitePage(page));
  },

  // Pre-created authenticated user
  authenticatedUser: async ({ seeder, baseURL }, use) => {
    fixtureAuthConfig(baseURL);
    const email = generateTestEmail('e2e-test');
    const session = await createFixtureIdentity(seeder, {
      email,
      name: 'E2E Test User',
      username: generateTestUsername('e2euser'),
    });

    await use({
      userId: session.userId,
      personId: session.personId,
      email,
    });
  },

  // Browser context with auth - uses E2E login endpoint for proper authentication
  authenticatedContext: async (
    { browser, baseURL, authenticatedUser, seeder },
    use
  ) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    try {
      const page = await context.newPage();
      await authenticateFixture(
        page,
        baseURL,
        authenticatedUser,
        seeder,
        '/events'
      );
      await waitForEventsLayout(page);
      await page.close();
      await use(context);
    } finally {
      await context.close();
    }
  },

  // Page with auth already set up
  authenticatedPage: async ({ authenticatedContext }, use) => {
    const page = await authenticatedContext.newPage();
    await use(page);
    await page.close();
  },

  // Unonboarded user - authenticated but no person record (for onboarding tests)
  unonboardedUser: async ({ seeder, baseURL }, use) => {
    fixtureAuthConfig(baseURL);
    const email = generateTestEmail('e2e-unonboarded');
    const session = await createFixtureIdentity(seeder, {
      email,
      name: 'E2E Unonboarded User',
      username: generateTestUsername('unonboarded'),
      skipPerson: true,
    });

    await use({
      userId: session.userId,
      personId: session.personId,
      email,
    });
  },

  // Keep the verified landing page alive so the session and Convex guard
  // finish loading once, in the same isolated tab the test will use.
  unonboardedPage: async (
    { browser, baseURL, unonboardedUser, seeder },
    use
  ) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    try {
      const page = await context.newPage();
      await authenticateFixture(
        page,
        baseURL,
        unonboardedUser,
        seeder,
        '/onboarding'
      );
      await use(page);
    } finally {
      await context.close();
    }
  },
});

/**
 * Re-export expect for convenience.
 */
export { expect } from '@playwright/test';

/**
 * Helper to generate unique test emails.
 */
export function generateTestEmail(prefix: string = 'e2e'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}@test.groupi.gg`;
}

/**
 * Helper to generate unique test usernames.
 */
export function generateTestUsername(prefix: string = 'e2e'): string {
  return `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Helper to format a date for date inputs.
 */
export function formatDateForInput(date: Date = new Date()): string {
  return date.toISOString().split('T')[0];
}

/**
 * Helper to get a future date string.
 */
export function getFutureDate(daysFromNow: number = 7): string {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  return formatDateForInput(date);
}
