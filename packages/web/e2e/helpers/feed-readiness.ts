import type { Locator, Page } from '@playwright/test';

// Only for a fresh read-only feed navigation. A card can render before the
// pinned and paginated subscriptions have both delivered their initial data.
export async function waitForFeed(page: Page, base: string, feed: Locator) {
  const loading = feed
    .getByRole('status')
    .filter({ hasText: /^Loading feed…$/ });
  const documentUrl = page.url();
  const checkRoute = () => {
    if (page.url() !== documentUrl || new URL(documentUrl).pathname !== base)
      throw new Error('Left the expected feed');
  };
  checkRoute();
  await feed.waitFor({ state: 'visible' });
  try {
    await loading.waitFor({ state: 'hidden', timeout: 15_000 });
  } catch (error) {
    if (
      !(error instanceof Error && error.name === 'TimeoutError') ||
      !(await feed.isVisible()) ||
      !(await loading.isVisible()) ||
      (await feed.getByRole('alert').count()) !== 0
    )
      throw error;
    checkRoute();
    // Reconnect a stalled initial subscription once. Never repeat a write,
    // the collection redirect, or a content assertion.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await feed.waitFor({ state: 'visible' });
    await loading.waitFor({ state: 'hidden', timeout: 30_000 });
  }
  checkRoute();
  if (await feed.getByRole('alert').count())
    throw new Error('Feed reported an error');
}
