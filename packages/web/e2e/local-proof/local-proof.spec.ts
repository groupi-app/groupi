import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/base.fixture';
import {
  authenticateFixture,
  fixtureAuthConfig,
} from '../helpers/fixture-auth';
import { OnboardingPage } from '../page-objects/onboarding.page';
import { SignInPage } from '../page-objects/sign-in.page';
import { selectFutureEventDate } from '../helpers/select-future-event-date';
import {
  classifyObserverTitle,
  classifyObserverView,
  observeEventHeader,
  observeObserverAuth,
  observeObserverErrors,
} from './observe-event-header';

async function sessionId(page: Page, origin: string) {
  const response = await page.request.get(
    new URL('/api/auth/get-session', origin).href,
    {
      maxRedirects: 0,
      timeout: 10_000,
    }
  );
  if (!response.ok())
    throw new Error(
      'Browser session check failed with HTTP status ' + response.status()
    );
  const session = (await response.json()).session;
  if (typeof session?.id === 'string' && session.id) return session.id;
  throw new Error('Browser session identity is unavailable');
}

test('onboards, captures sign-in email, and synchronizes a persisted Event edit', async ({
  unonboardedPage: creator,
  unonboardedUser,
  browser,
  page,
  baseURL,
  seeder,
}) => {
  test.setTimeout(120_000);
  const { origin } = fixtureAuthConfig(baseURL);
  console.log('GROUPI_PROOF_STEP_AUTH');
  const auth = new SignInPage(page);
  await page.goto('/sign-in');
  await auth.emailInput.fill('local-proof@test.groupi.gg');
  await auth.magicLinkButton.focus();
  await expect(auth.magicLinkButton).toBeFocused();
  await auth.magicLinkButton.press('Enter');
  await expect(page.getByText(/sign-in link sent/i).first()).toBeVisible();

  console.log('GROUPI_PROOF_STEP_ONBOARDING');
  const onboarding = new OnboardingPage(creator);
  await creator.goto('/onboarding');
  await onboarding.fillProfile({ username: 'localproof', name: 'Local Proof' });
  await onboarding.continueButton.click();
  try {
    await expect(creator).toHaveURL(new URL('/events', origin).href);
  } catch (error) {
    const current = new URL(creator.url());
    let view = 'OTHER_ROUTE';
    if (current.origin === origin && current.pathname === '/sign-in') {
      view = 'SIGN_IN';
    } else if (
      current.origin === origin &&
      current.pathname === '/onboarding'
    ) {
      view = (await onboarding.continueButton.isVisible().catch(() => false))
        ? 'ONBOARDING_FORM'
        : 'ONBOARDING_GUARD';
    }
    console.log('GROUPI_PROOF_ONBOARDING_VIEW_' + view);
    throw error;
  }

  const scenario = process.env.GROUPI_LOCAL_PROOF;
  if (scenario === 'backend-failure' || scenario === 'cancelled') {
    console.log('GROUPI_PROOF_READY_FOR_DRILL');
    await expect
      .poll(
        async () => {
          try {
            const response = await creator.request.get(
              'http://localhost:3211/api/v2/health',
              { timeout: 1000 }
            );
            return response.ok();
          } catch {
            return false;
          }
        },
        { timeout: 45_000 }
      )
      .toBe(false);
    throw new Error('Observed isolated backend outage');
  }

  if (process.env.GROUPI_LOCAL_PROOF === 'application-failure') {
    throw new Error('Induced browser proof failure');
  }

  console.log('GROUPI_PROOF_STEP_CREATE');
  await creator.goto('/create');
  await creator.getByTestId('new-event-title').fill('Local proof Event');
  await creator.getByTestId('new-event-next-button').click();
  await creator.getByTestId('single-date-button').click();
  console.log('GROUPI_PROOF_STEP_CREATE_DATE');
  await selectFutureEventDate(creator);
  await creator.getByTestId('new-event-next-button').click();

  console.log('GROUPI_PROOF_STEP_CREATE_PERMISSIONS');
  await expect(
    creator.getByRole('heading', { name: 'Permissions', exact: true })
  ).toBeVisible();
  await creator.getByRole('button', { name: 'Next', exact: true }).click();

  console.log('GROUPI_PROOF_STEP_CREATE_ADDONS');
  await expect(
    creator.getByRole('heading', { name: 'Add-ons', exact: true })
  ).toBeVisible();
  await creator
    .getByRole('button', { name: 'Create Event', exact: true })
    .click();
  await expect(creator).toHaveURL(/\/event\/[^/?#]+$/);
  const event = creator.url();
  await expect(creator.getByTestId('event-title')).toHaveText(
    'Local proof Event'
  );

  console.log('GROUPI_PROOF_STEP_INVITE');
  await creator.goto(event + '/invite');
  await creator.getByRole('button', { name: 'Invite', exact: true }).click();
  const invite = creator.getByRole('dialog', {
    name: 'Invite People',
    exact: true,
  });
  await invite.getByRole('tab', { name: 'Email', exact: true }).click();
  await invite
    .locator('#manual-email')
    .fill('local-proof-invite@test.groupi.gg');
  await invite.getByRole('button', { name: 'Add to list' }).click();
  await invite.getByRole('button', { name: 'Send (1)', exact: true }).click();
  await expect(invite.getByText('Sent', { exact: true })).toBeVisible();
  console.log('GROUPI_PROOF_STEP_INVITE_SENT');

  console.log('GROUPI_PROOF_STEP_SYNC');
  const observerContext = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const observer = await observerContext.newPage();
    const observerError = observeObserverErrors(observer);
    const observerAuth = observeObserverAuth(observer, origin);
    const socketMarker = observeEventHeader(
      observer,
      new URL(event).pathname.split('/').at(-1)!,
      'Local proof Event',
      'Updated local proof Event'
    );
    console.log('GROUPI_PROOF_STEP_SYNC_LOGIN');
    await authenticateFixture(
      observer,
      baseURL,
      unonboardedUser,
      seeder,
      '/events'
    );
    console.log('GROUPI_PROOF_STEP_SYNC_SESSION');
    if (
      (await sessionId(observer, origin)) === (await sessionId(creator, origin))
    ) {
      throw new Error('The observer did not establish an independent session');
    }
    console.log('GROUPI_PROOF_STEP_SYNC_EDIT');
    await creator.goto(event + '/settings/details', {
      waitUntil: 'domcontentloaded',
    });
    const settingsTitle = creator.getByRole('textbox', {
      name: 'Title',
      exact: true,
    });
    const unavailable = creator.getByRole('heading', {
      name: 'Settings unavailable',
    });
    await expect(settingsTitle.or(unavailable)).toBeVisible();
    if (await unavailable.isVisible())
      throw new Error('Event settings access denied');
    await settingsTitle.fill('Updated local proof Event');
    // Establish the observer subscription while foregrounded. Do not introduce
    // a focus-triggered auth refresh in the measurement window after Save.
    await observer.bringToFront();
    console.log('GROUPI_PROOF_STEP_SYNC_VIEW');
    observerAuth.reset();
    await observer.goto(event, { waitUntil: 'domcontentloaded' });
    await expect(observer.getByTestId('event-title')).toHaveText(
      'Local proof Event'
    );
    console.log('GROUPI_PROOF_STEP_SYNC_SAVE');
    await creator
      .getByRole('button', { name: 'Save changes', exact: true })
      .click();
    await expect(creator.getByLabel('Event settings changes')).toBeHidden();
    console.log('GROUPI_PROOF_STEP_SYNC_LIVE');
    try {
      await expect(observer.getByTestId('event-title')).toHaveText(
        'Updated local proof Event',
        { timeout: 20_000 }
      );
    } catch {
      const marker = socketMarker();
      console.log('GROUPI_PROOF_SOCKET_' + marker.state);
      console.log('GROUPI_PROOF_SOCKET_AGE_' + marker.age);
      if (marker.authError)
        console.log('GROUPI_PROOF_OBSERVER_SOCKET_AUTH_ERROR');
      const { latestHttp, failureSeen } = observerAuth.read();
      console.log('GROUPI_PROOF_OBSERVER_SESSION_HTTP_' + latestHttp.SESSION);
      console.log('GROUPI_PROOF_OBSERVER_TOKEN_HTTP_' + latestHttp.TOKEN);
      console.log(
        'GROUPI_PROOF_OBSERVER_SESSION_FAILURE_' + failureSeen.SESSION
      );
      console.log('GROUPI_PROOF_OBSERVER_TOKEN_FAILURE_' + failureSeen.TOKEN);
      if (marker.multipleHeaderSockets)
        console.log('GROUPI_PROOF_MULTIPLE_HEADER_SOCKETS');
      for (const failure of marker.queryFailures)
        console.log('GROUPI_PROOF_OBSERVER_QUERY_FAILURE_' + failure);
      const error = observerError();
      console.log('GROUPI_PROOF_OBSERVER_ERROR_' + error.category);
      console.log('GROUPI_PROOF_OBSERVER_SOURCE_' + error.source);
      console.log(
        'GROUPI_PROOF_OBSERVER_TITLE_' +
          (await classifyObserverTitle(
            observer,
            'Local proof Event',
            'Updated local proof Event'
          ))
      );
      console.log(
        'GROUPI_PROOF_OBSERVER_VIEW_' +
          (await classifyObserverView(observer, event))
      );
      // Keep a live update failure red. Check persistence for diagnosis only.
      await observer.reload({ waitUntil: 'domcontentloaded' });
      try {
        await expect(observer.getByTestId('event-title')).toHaveText(
          'Updated local proof Event'
        );
      } catch {
        throw new Error('Event edit missing after observer reload');
      }
      throw new Error('Event edit persisted without a live observer update');
    }
    console.log('GROUPI_PROOF_STEP_SYNC_RELOAD');
    await observer.reload({ waitUntil: 'domcontentloaded' });
    await expect(observer.getByTestId('event-title')).toHaveText(
      'Updated local proof Event'
    );
  } finally {
    await observerContext.close();
  }
});
