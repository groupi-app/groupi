import { expect, type Page } from '@playwright/test';

export async function selectFutureEventDate(page: Page): Promise<number> {
  await expect(
    page.getByRole('heading', { name: 'Event Date/Time', exact: true })
  ).toBeVisible();

  const target = await page.evaluate(() => {
    const now = new Date();
    const date = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      18
    );
    // The calendar's dropdown layout currently stops at the end of this
    // year. On December 31 use the latest selectable time that is still ahead.
    if (date.getFullYear() !== now.getFullYear()) {
      date.setTime(now.getTime());
      date.setHours(23, 59, 0, 0);
    }
    if (date <= now) return null;

    const dayLabel = new Intl.DateTimeFormat('en-US', {
      month: 'long',
      day: 'numeric',
    }).format(date);
    return {
      nextMonth: date.getMonth() !== now.getMonth(),
      sameDay:
        date.getDate() === now.getDate() && date.getMonth() === now.getMonth(),
      dayLabel,
      time:
        date.getHours().toString().padStart(2, '0') +
        ':' +
        date.getMinutes().toString().padStart(2, '0'),
      epoch: date.getTime(),
    };
  });
  if (!target)
    throw new Error('No future time is available in this calendar year');

  if (target.nextMonth) {
    await page.getByRole('button', { name: /next month/i }).click();
  }
  if (!target.sameDay) {
    await page
      .getByRole('button', {
        name: new RegExp(target.dayLabel + '(?!\\d)', 'i'),
      })
      .click();
  }
  await page.getByLabel('Time', { exact: true }).fill(target.time);
  return target.epoch;
}
