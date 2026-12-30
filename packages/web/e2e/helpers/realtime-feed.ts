import type { Page } from '@playwright/test';

async function observe(page: Page, eventUrl: string) {
  const expected = new URL(eventUrl);
  const redirected = () => {
    const current = new URL(page.url());
    return (
      current.origin !== expected.origin ||
      current.pathname !== expected.pathname
    );
  };
  if (redirected()) return 'realtime-feed-redirected';

  const feed = page.locator('section#posts');
  const [leaving, loadingEvent, eventError, present, error, loading, entries] =
    await Promise.all([
      page.getByText('Redirecting to events…', { exact: true }).count(),
      page.getByText('Loading event…', { exact: true }).count(),
      page
        .getByRole('heading', {
          name: /^(Something Went Wrong|Connection Error|Event Not Found|Sign In Required|Access Denied)$/,
        })
        .count(),
      feed.count(),
      feed
        .getByText('The feed is unavailable. Access may have changed.', {
          exact: true,
        })
        .count(),
      feed.getByText('Loading feed…', { exact: true }).count(),
      feed.locator(':scope > ul > li').count(),
    ]);
  if (leaving || redirected()) return 'realtime-feed-redirected';
  if (!present) {
    if (eventError) return 'realtime-feed-event-error';
    if (loadingEvent) return 'realtime-feed-event-loading';
    return 'realtime-feed-absent';
  }
  if (error) return 'realtime-feed-error';
  if (loading) return 'realtime-feed-loading';
  if (entries) return 'realtime-feed-nonempty';
  return 'realtime-feed-other';
}

// A failed probe must never replace the assertion or wait for page recovery.
export async function realtimeFeedPhase(page: Page, eventUrl: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      observe(page, eventUrl),
      new Promise<string>(resolve => {
        timer = setTimeout(() => resolve('realtime-feed-unavailable'), 500);
      }),
    ]);
  } catch {
    return 'realtime-feed-unavailable';
  } finally {
    clearTimeout(timer);
  }
}
