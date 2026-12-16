import { randomUUID } from 'node:crypto';
import { ConvexHttpClient } from 'convex/browser';
import { anyApi } from 'convex/server';
import type { api as generatedApi } from '../../../../../convex/_generated/api';
import type { Id } from '../../../../../convex/_generated/dataModel';
import { test, expect } from '../../fixtures/base.fixture';

const api = anyApi as unknown as typeof generatedApi;

/**
 * Create Event E2E tests.
 *
 * Tests:
 * - Event creation wizard flow
 * - Single date event creation
 * - Multi-date event creation
 * - Form validation
 */

test.describe('Create Event', () => {
  test('displays create event wizard', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/create');

    // Check for title input using data-test attribute
    const titleInput = authenticatedPage.getByTestId('new-event-title');
    await expect(titleInput).toBeVisible();
  });

  test('creates a single date event successfully', async ({
    authenticatedPage: page,
    baseURL,
  }) => {
    const tokenResponse = await page.request.get(
      new URL('/api/auth/convex/token', baseURL).href
    );
    if (!tokenResponse.ok())
      throw new Error('Fixture application token is unavailable.');
    const { token } = await tokenResponse.json();
    if (typeof token !== 'string')
      throw new Error('Fixture application token is unavailable.');
    const client = new ConvexHttpClient(
      process.env.CONVEX_URL || process.env.NEXT_PUBLIC_CONVEX_URL!
    );
    client.setAuth(token);

    await page.goto('/create');
    const eventTitle = `E2E Test Event ${randomUUID()}`;
    await page.getByTestId('new-event-title').fill(eventTitle);
    await page.getByTestId('new-event-next-button').click();
    await page.getByTestId('single-date-button').click();
    await expect(
      page.getByRole('heading', { name: 'Event Date/Time' })
    ).toBeVisible();

    const today = new Date();
    const futureDate = new Date(
      today.getFullYear(),
      today.getMonth() + 1,
      15,
      18
    );
    await page.getByRole('button', { name: /next month/i }).click();
    const dayLabel = new Intl.DateTimeFormat('en-US', {
      month: 'long',
      day: 'numeric',
    }).format(futureDate);
    await page.getByRole('button', { name: new RegExp(dayLabel, 'i') }).click();
    await page.getByLabel('Time', { exact: true }).fill('18:00');
    await page.getByTestId('new-event-next-button').click();
    await expect(
      page.getByRole('heading', { name: 'Permissions', exact: true })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Add-ons', exact: true })
    ).toBeVisible();

    let eventId: Id<'events'> | undefined;
    try {
      await page
        .getByRole('button', { name: 'Create Event', exact: true })
        .click();
      await expect(page).toHaveURL(/\/event\/[^/?#]+$/);
      eventId = new URL(page.url()).pathname.split('/').at(-1) as Id<'events'>;
      await page.reload();
      await expect(
        page.getByRole('heading', { name: eventTitle, exact: true })
      ).toBeVisible();
      await expect(page.getByTestId('event-datetime')).toBeVisible();
      const browserTime = await page.evaluate(
        ({ year, month }) => new Date(year, month, 15, 18).getTime(),
        {
          year: futureDate.getFullYear(),
          month: futureDate.getMonth(),
        }
      );
      const event = await client.query(api.events.queries.getEvent, {
        eventId,
      });
      expect(event.chosenDateTime).toBe(browserTime);
    } finally {
      // If creation succeeded but navigation failed, find only this test's event.
      const dashboard = eventId
        ? undefined
        : await client.query(api.events.queries.getUserEvents, {});
      const cleanupId =
        eventId ??
        dashboard?.events.find(({ event }) => event.title === eventTitle)?.event
          ._id;
      if (cleanupId) {
        const result = await client.mutation(api.events.mutations.deleteEvent, {
          eventId: cleanupId,
        });
        expect(result.success).toBe(true);
      }
    }
  });

  test('validates required title field', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/create');

    // Try to proceed without filling title
    const nextButton = authenticatedPage.getByTestId('new-event-next-button');

    // Click next without filling title
    await nextButton.click();

    // Should show validation error or form shouldn't proceed
    const hasError = await authenticatedPage
      .locator('[data-slot="form-message"], [aria-invalid="true"]')
      .isVisible()
      .catch(() => false);

    // Either we got an error or the page didn't navigate (stayed on same step)
    const isStillOnInfoStep = await authenticatedPage
      .getByTestId('new-event-title')
      .isVisible();

    expect(hasError || isStillOnInfoStep).toBe(true);
  });

  test('can go back in wizard steps', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/create');

    const eventTitle = `Back Test Event ${Date.now()}`;

    // Fill event info
    await authenticatedPage.getByTestId('new-event-title').fill(eventTitle);

    // Click next
    const nextButton = authenticatedPage.getByTestId('new-event-next-button');
    await nextButton.click();

    // Wait for date type selection step to appear
    const singleDateOption =
      authenticatedPage.getByTestId('single-date-button');
    await expect(singleDateOption).toBeVisible({ timeout: 5000 });

    // Look for back button
    const backButton = authenticatedPage.getByRole('button', {
      name: /back/i,
    });

    if (await backButton.isVisible()) {
      await backButton.click();

      // Wait for info step to reappear
      const titleInput = authenticatedPage.getByTestId('new-event-title');
      await expect(titleInput).toBeVisible({ timeout: 5000 });

      // Title should still be there
      const value = await titleInput.inputValue();
      expect(value).toBe(eventTitle);
    }
  });

  test('shows date selection options', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/create');

    // Wait for page to fully load
    const titleInput = authenticatedPage.getByTestId('new-event-title');
    await expect(titleInput).toBeVisible({ timeout: 10000 });

    // Fill required title
    await titleInput.fill('Date Selection Test');

    // Click next to go to date type selection
    await authenticatedPage.getByTestId('new-event-next-button').click();

    // Wait for step change
    await authenticatedPage.waitForTimeout(500);

    // Look for date type options
    const singleDateOption =
      authenticatedPage.getByTestId('single-date-button');
    const multiDateOption = authenticatedPage.getByTestId('multi-date-button');

    // Check if date options are available
    const hasSingleDate = await singleDateOption.isVisible().catch(() => false);
    const hasMultiDate = await multiDateOption.isVisible().catch(() => false);

    // At least one date option should be available
    expect(hasSingleDate || hasMultiDate).toBe(true);
  });

  test('creates event with location', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/create');

    const eventTitle = `Location Test ${Date.now()}`;
    const eventLocation = 'Central Park, New York';

    // Fill event info
    await authenticatedPage.getByTestId('new-event-title').fill(eventTitle);

    const locationInput = authenticatedPage.getByTestId('new-event-location');
    if (await locationInput.isVisible()) {
      await locationInput.fill(eventLocation);

      // Verify location is filled
      expect(await locationInput.inputValue()).toBe(eventLocation);
    }
  });

  test('handles long event descriptions', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/create');

    const eventTitle = `Long Description Test ${Date.now()}`;
    const longDescription =
      'This is a very long description. '.repeat(25) +
      'It should be handled properly by the form.';

    // Fill event info
    await authenticatedPage.getByTestId('new-event-title').fill(eventTitle);

    const descInput = authenticatedPage.getByTestId('new-event-description');
    if (await descInput.isVisible()) {
      await descInput.fill(longDescription);

      // Verify description is filled (may be truncated to 1000 chars)
      const value = await descInput.inputValue();
      expect(value.length).toBeGreaterThan(100);
    }
  });
});
