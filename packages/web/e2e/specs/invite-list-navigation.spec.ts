import { test, expect } from '../fixtures/base.fixture';

// Requires the existing authorized E2E fixture setup and matching deployment.
// Never saves a list or sends invitations; fixture accounts are cleaned up by
// base.fixture. Component-boundary tests cannot substitute for this Next route test.
for (const legacy of [false, true]) {
  test(`Invite List Keep/Discard and Next unmount (${legacy ? 'capability disabled' : 'browser default'})`, async ({
    authenticatedPage: page,
  }, testInfo) => {
    test.setTimeout(60_000);
    if (legacy) {
      await page.addInitScript(() => {
        Object.defineProperty(window, 'navigation', {
          value: undefined,
          configurable: true,
        });
      });
    }
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.bringToFront();
    // Enter Account through the authenticated Settings layout so the account
    // query starts after the browser has resolved auth and onboarding.
    const usesSettingsSidebar = !testInfo.project.use.isMobile;
    const listsParent = usesSettingsSidebar
      ? /\/settings\/account$/
      : /\/settings$/;
    const settings = usesSettingsSidebar
      ? page.getByRole('navigation', { name: 'Settings', exact: true })
      : page;
    const accountLink = settings.getByRole('link', {
      name: 'Account',
      exact: true,
    });
    const parentLink = usesSettingsSidebar
      ? accountLink
      : page.getByRole('link', { name: 'Settings', exact: true });
    await page.goto(
      usesSettingsSidebar ? '/settings/notifications' : '/settings',
      { waitUntil: 'domcontentloaded' }
    );
    // The settings links mount only after session, Convex and onboarding resolve.
    await expect(accountLink).toBeVisible({ timeout: 30_000 });
    await accountLink.click();
    await expect(page).toHaveURL(/\/settings\/account$/);
    await expect(page.getByLabel('Username', { exact: true })).toBeVisible();
    if (!usesSettingsSidebar) {
      await parentLink.click();
      await expect(page).toHaveURL(listsParent);
    }
    const listsLink = page.getByRole('link', {
      name: 'Invite lists',
      exact: true,
    });
    await expect(listsLink).toBeVisible(); // A sign-in redirect must fail, not skip.
    await listsLink.click();
    await expect(page).toHaveURL(/\/settings\/invite-lists$/);
    await page
      .getByRole('button', { name: 'Create invite list', exact: true })
      .click();
    const name = page.getByLabel('List name', { exact: true });
    await name.fill('Unsaved browser history regression');
    await name.focus();
    await name.evaluate(input =>
      (input as HTMLInputElement).setSelectionRange(2, 8)
    );
    const historyLength = await page.evaluate(() => history.length);

    await page.evaluate(() => history.back());
    await expect(
      page.getByRole('heading', {
        name: 'Discard this invite list?',
        exact: true,
      })
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Keep Editing', exact: true })
      .click();
    await expect(page).toHaveURL(/\/settings\/invite-lists$/);
    await expect(name).toHaveValue('Unsaved browser history regression');
    await expect(name).toBeFocused();
    expect(
      await name.evaluate(input => {
        const { selectionStart, selectionEnd } = input as HTMLInputElement;
        return [selectionStart, selectionEnd];
      })
    ).toEqual([2, 8]);

    await page.evaluate(() => history.back());
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(page).toHaveURL(listsParent);
    await expect(name).toHaveCount(0);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
    await page.evaluate(() => history.forward());
    await expect(page).toHaveURL(/\/settings\/invite-lists$/);
    await page
      .getByRole('button', { name: 'Create invite list', exact: true })
      .click();
    await expect(name).toHaveValue('');

    // Next Link navigation must obey the same guard and unmount on Discard.
    await name.fill('Unsaved Next Link regression');
    await parentLink.click();
    await page
      .getByRole('button', { name: 'Keep Editing', exact: true })
      .click();
    await expect(name).toHaveValue('Unsaved Next Link regression');
    await expect(page).toHaveURL(/\/settings\/invite-lists$/);
    await parentLink.click();
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(page).toHaveURL(listsParent);
    await expect(name).toHaveCount(0);
    await listsLink.click();
    await page
      .getByRole('button', { name: 'Create invite list', exact: true })
      .click();
    await expect(name).toHaveValue('');
    await expect(name).toBeFocused();
    await page.evaluate(() => history.back());
    await expect(page).toHaveURL(listsParent);
    await expect(
      page.getByRole('button', { name: 'Keep Editing', exact: true })
    ).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
