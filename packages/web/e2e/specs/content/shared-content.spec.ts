import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { test, expect, waitForEventsLayout } from '../../fixtures/base.fixture';
import { ConvexHttpClient } from 'convex/browser';
import { anyApi } from 'convex/server';
import type { api as generatedApi } from '../../../../../convex/_generated/api';
const api = anyApi as unknown as typeof generatedApi;
import type { Id } from '../../../../../convex/_generated/dataModel';
import { observeHydrationRegion } from '../../helpers/hydration-breakpoint';
import { observeHydrationShell } from '../../helpers/hydration-shell';
import { observeHydrationCallSite } from '../../helpers/hydration-error-source';
import { ConvexSeeder } from '../../helpers/convex-seeder';
import {
  authenticateFixture,
  fixtureAuthConfig,
} from '../../helpers/fixture-auth';

const formQuestion = 'What would you like us to know?';

// Run only against the explicitly configured isolated fixture deployment.
// Example selection: --project=chromium content/shared-content.spec.ts
// Both responsive layouts are exercised here; this is browser, not device QA.
test.use({
  trace: 'off',
  video: 'off',
  screenshot: 'off',
  hasTouch: false,
  isMobile: false,
});

function pageErrorCategory(error: Error) {
  const message = error.message;
  if (/minified react error #418\b/i.test(message)) {
    if (/args(?:%5B%5D|\[\])=text(?:[&\s]|$)/i.test(message))
      return 'page-hydration-text';
    if (/args(?:%5B%5D|\[\])=HTML(?:[&\s]|$)/i.test(message))
      return 'page-hydration-html';
  }
  if (/minified react error #422\b/i.test(message))
    return 'page-hydration-boundary';
  if (/minified react error #423\b/i.test(message))
    return 'page-hydration-root';
  if (/hydration|minified react error #(418|421|425)\b/i.test(message))
    return 'page-hydration';
  if (
    /minified react error #185\b|maximum update depth exceeded/i.test(message)
  )
    return 'page-react-depth';
  if (/minified react error #\d+\b/i.test(message))
    return 'page-react-minified';
  if (/service worker|serviceworker/i.test(message))
    return 'page-service-worker';
  if (/content security policy|violates.* csp/i.test(message))
    return 'page-content-security-policy';
  if (
    /page.*closed|frame.*detached|execution context was destroyed/i.test(
      message
    )
  )
    return 'page-closed';
  if (
    /net::ERR_ABORTED|NS_BINDING_ABORTED|(?:frame load|navigation) (?:was )?(?:interrupted|cancelled|canceled)/i.test(
      message
    )
  )
    return 'page-navigation-abort';
  if (error.name === 'AbortError' || /^AbortError\b/.test(message))
    return 'page-abort';
  if (
    error.name === 'ChunkLoadError' ||
    /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|loading chunk .+ failed/i.test(
      message
    )
  )
    return 'page-chunk-load';
  if (
    /ResizeObserver loop (?:limit exceeded|completed with undelivered notifications)/i.test(
      message
    )
  )
    return 'page-resize-observer';
  if (/failed to fetch|load failed|networkerror|websocket/i.test(message))
    return 'page-network';
  if (/^Script error\.?$/i.test(message.trim())) return 'page-script-error';
  if (error.name === 'ReferenceError') return 'page-reference';
  if (error.name === 'TypeError') return 'page-type';
  return 'page-runtime';
}

function pageErrorRoute(url: string) {
  const [, parent, , section, leaf] = new URL(url).pathname.split('/');
  if (parent !== 'event' && parent !== 'groups') return 'other';
  const scope = parent === 'event' ? 'event' : 'group';
  if (!section) return `${scope}-feed`;
  if (section === 'addon') return `${scope}-addon`;
  if (scope === 'group' && section === 'settings' && leaf === 'content')
    return 'group-content-settings';
  if (section === 'new-post' || section === 'post' || section === 'posts')
    return `${scope}-post`;
  if (section === 'forms' || section === 'lists' || section === 'polls')
    return `${scope}-${section}-${leaf === 'new' ? 'create' : 'view'}`;
  return 'other';
}

async function openChoice(
  page: Page,
  base: string,
  choice: string,
  narrow: boolean,
  phase: (name: string) => void
) {
  // The owner must be foregrounded before waiting for live Group policies.
  await page.bringToFront();
  if (new URL(page.url()).pathname !== base) await page.goto(base);
  const trigger = page
    .getByRole('button', { name: 'New content', exact: true })
    .and(page.locator(`[aria-haspopup="${narrow ? 'dialog' : 'menu'}"]`));
  await expect(trigger).toBeVisible();
  try {
    // Group creation waits for three live policy queries after navigation.
    await expect(trigger).toBeEnabled(
      base.startsWith('/groups/') ? { timeout: 30_000 } : {}
    );
  } catch (error) {
    const expectedTriggerVisible = await trigger.isVisible().catch(() => false);
    const anyTriggerVisible = await page
      .getByRole('button', { name: 'New content', exact: true })
      .isVisible()
      .catch(() => false);
    if (expectedTriggerVisible) {
      const visible = await page
        .evaluate(() => document.visibilityState === 'visible')
        .catch(() => undefined);
      if (visible === false) phase('shared-chooser-disabled-background');
      else if (base.startsWith('/event/'))
        phase('shared-chooser-disabled-event-layout');
      else if (narrow) phase('shared-chooser-disabled-group-policies');
      else phase('shared-chooser-disabled-group-desktop');
    } else {
      phase(
        anyTriggerVisible
          ? 'shared-chooser-layout-changed'
          : 'shared-chooser-disappeared'
      );
    }
    throw error;
  }
  await trigger.click();
  const overlay = narrow
    ? page.getByRole('dialog', { name: 'New content', exact: true })
    : page.getByRole('menu', { name: 'New content', exact: true });
  await expect(overlay).toBeVisible();
  for (const name of ['Post', 'Form', 'List', 'Poll']) {
    await expect(
      overlay.getByRole(narrow ? 'link' : 'menuitem', { name, exact: true })
    ).toBeVisible();
  }
  await overlay
    .getByRole(narrow ? 'link' : 'menuitem', { name: choice, exact: true })
    .click();
}

async function createContent(
  initialPage: Page,
  replaceOwnerPage: () => Promise<Page>,
  base: string,
  context: 'event' | 'group',
  narrow: boolean,
  suffix: string,
  routes: string[],
  phase: (name: string) => void,
  verifyPersistence = true
) {
  let page = initialPage;
  const title = (kind: string) => `Acceptance ${context} ${kind} ${suffix}`;
  phase('shared-post');
  await openChoice(page, base, 'Post', narrow, phase);
  // The menu closes before client routing and the editor finish mounting.
  // Avoid filling a transient field while switching between content owners.
  phase('shared-post-route');
  const composerPath = context === 'event' ? 'new-post' : 'posts/new';
  await page.waitForURL(url => url.pathname === `${base}/${composerPath}`);
  phase('shared-post-editor');
  const postTitle = page
    .getByLabel('Title', { exact: true })
    .and(page.getByTestId('post-editor-title'));
  const editor = page
    .getByTestId('post-editor-body')
    .locator('[contenteditable="true"]');
  await expect(editor).toBeVisible({ timeout: 30_000 });
  await expect(postTitle).toBeEditable();
  phase('shared-post-title');
  await postTitle.fill(title('Post'));
  await expect(postTitle).toHaveValue(title('Post'));
  phase('shared-post');
  await editor.fill(`Persisted ${context} discussion ${suffix}`);
  await page
    .getByRole('button', {
      name: context === 'event' ? 'Post' : 'Publish post',
      exact: true,
    })
    .click();
  if (context === 'event') {
    // Event publishing intentionally returns to its parent feed.
    await expect(page).toHaveURL(new RegExp(`${base}$`));
    const savedCard = page
      .getByTestId('post-card')
      .filter({ hasText: title('Post') });
    await expect(savedCard).toBeVisible();
    await savedCard.click();
  }
  await expect(page).toHaveURL(
    new RegExp(`${base}/(?:post|posts)/(?!new$)[^/]+$`)
  );
  routes.push(new URL(page.url()).pathname);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: title('Post'), exact: true })
  ).toBeVisible();
  await expect(
    page.getByText(`Persisted ${context} discussion ${suffix}`, { exact: true })
  ).toBeVisible();

  if (context === 'event') phase('shared-event-post-return');
  await page
    .getByRole('link', { name: /^Back to / })
    .and(page.locator(`a[href="${base}"]`))
    .click();
  await expect(page).toHaveURL(url => url.pathname === base);

  // Tool details have no feed return link. Open the feed in a fresh document
  // after closing the page that held the detail subscriptions.
  async function returnFromTool() {
    page = await replaceOwnerPage();
    await page.goto(base);
    await expect(page).toHaveURL(url => url.pathname === base);
    // The fresh document can show the feed shell before its subscriptions
    // resolve. Every return follows creation of this owner's saved form.
    const feed = page.getByRole('region', { name: 'Feed', exact: true });
    await expect(
      feed.getByRole('heading', { name: title('Form'), exact: true })
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      feed.getByRole('status').filter({ hasText: /^Loading feed…$/ })
    ).toBeHidden({ timeout: 30_000 });
  }

  phase('shared-form');
  await openChoice(page, base, 'Form', narrow, phase);
  await page.waitForURL(url => url.pathname === `${base}/forms/new`);
  await page.getByLabel('Form title', { exact: true }).fill(title('Form'));
  await page.getByRole('button', { name: 'Add question', exact: true }).click();
  await page.getByLabel('Question text', { exact: true }).fill(formQuestion);
  await page.getByRole('button', { name: 'Create form', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${base}/forms/(?!new$)[^/]+$`));
  routes.push(new URL(page.url()).pathname);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: title('Form'), exact: true })
  ).toBeVisible();
  if (verifyPersistence) {
    await page
      .getByLabel(formQuestion, { exact: true })
      .fill(`Feedback ${suffix}`);
    await page
      .getByRole('button', { name: 'Submit response', exact: true })
      .click();
    await expect(
      page.getByText('Response saved.', { exact: true })
    ).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(formQuestion, { exact: true })).toHaveValue(
      `Feedback ${suffix}`
    );
  }

  await returnFromTool();
  phase('shared-list');
  await openChoice(page, base, 'List', narrow, phase);
  await expect(page).toHaveURL(url => url.pathname === `${base}/lists/new`);
  await page.getByLabel('List title', { exact: true }).fill(title('List'));
  await page.getByRole('button', { name: 'Create list', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${base}/lists/(?!new$)[^/]+$`));
  routes.push(new URL(page.url()).pathname);
  if (verifyPersistence) {
    await page
      .getByLabel('New entry', { exact: true })
      .fill(`Saved entry ${suffix}`);
    await page.getByRole('button', { name: 'Add entry', exact: true }).click();
    await expect(
      page
        .getByRole('region', { name: 'List entries' })
        .getByText(`Saved entry ${suffix}`, { exact: true })
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole('heading', { name: title('List'), exact: true })
    ).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'List entries' })
        .getByText(`Saved entry ${suffix}`, { exact: true })
    ).toBeVisible();
  }

  await returnFromTool();
  phase('shared-poll');
  await openChoice(page, base, 'Poll', narrow, phase);
  await expect(page).toHaveURL(url => url.pathname === `${base}/polls/new`);
  await page.getByLabel('Poll title', { exact: true }).fill(title('Poll'));
  await page.getByRole('button', { name: 'Create poll', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${base}/polls/(?!new$)[^/]+$`));
  routes.push(new URL(page.url()).pathname);
  if (verifyPersistence) {
    await page.getByRole('radio', { name: 'Yes', exact: true }).check();
    await expect(page.getByText('Vote saved.', { exact: true })).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole('heading', { name: title('Poll'), exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('radio', { name: 'Yes', exact: true })
    ).toBeChecked();

    phase('shared-reopen-form');
    // Reopen the saved interactions in the feed, independently of settings.
    await returnFromTool();
    const feed = page.getByRole('region', { name: 'Feed', exact: true });
    const formCard = feed.locator('[data-slot="card"]').filter({
      has: page.getByRole('heading', { name: title('Form'), exact: true }),
    });
    await formCard
      .getByRole('button', { name: 'Fill out form', exact: true })
      .click();
    // The embedded form starts a separate subscription only after expansion.
    // Distinguish a panel that never mounts from an incorrect saved answer.
    phase('shared-reopen-form-loading');
    const answer = formCard.getByLabel(formQuestion, { exact: true });
    await expect(answer).toBeVisible({ timeout: 30_000 });
    phase('shared-reopen-form-value');
    await expect(answer).toHaveValue(`Feedback ${suffix}`);

    phase('shared-reopen-list');
    const listCard = feed.locator('[data-slot="card"]').filter({
      has: page.getByRole('heading', { name: title('List'), exact: true }),
    });
    await listCard
      .getByRole('button', { name: 'Open list', exact: true })
      .click();
    await expect(
      listCard
        .getByRole('region', { name: 'List entries' })
        .getByText(`Saved entry ${suffix}`, { exact: true })
    ).toBeVisible();

    phase('shared-reopen-poll');
    const pollCard = feed.getByRole('article').filter({
      has: page.getByRole('heading', { name: title('Poll'), exact: true }),
    });
    await expect(
      pollCard.getByRole('radio', { name: 'Yes', exact: true })
    ).toBeChecked();
  }

  return { Form: routes.at(-3)!, List: routes.at(-2)!, Poll: routes.at(-1)! };
}

async function verifyManagerGroupLinks(
  ownerContext: BrowserContext,
  prepareOwnerPage: (page: Page) => Promise<void>,
  base: string,
  eventBase: string,
  content: Awaited<ReturnType<typeof createContent>>,
  suffix: string,
  phase: (name: string) => void
) {
  const kinds = ['Form', 'List', 'Poll'] as const;
  for (const kind of kinds) {
    const collection = `${kind.toLowerCase()}s`;
    phase('shared-group-manager-index');
    await visitAsManager(async manager => {
      await manager.goto(`${base}/${collection}`);
      await expect(manager).toHaveURL(
        url =>
          url.pathname === `${base}/settings/content` &&
          url.hash === `#${collection}`
      );
      // This settings page mounts all three collections concurrently.
      await Promise.all(
        kinds.map(item =>
          expect(
            manager
              .getByRole('region', { name: `${item}s`, exact: true })
              .getByRole('link', {
                name: `Manage Acceptance group ${item} ${suffix}`,
                exact: true,
              })
          ).toBeVisible()
        )
      );
    });
  }
  for (const kind of kinds) {
    phase('shared-group-cross-parent');
    // Even a creator cannot access the same tool through another parent.
    await visitAsManager(async manager => {
      await manager.goto(content[kind].replace(base, eventBase));
      await expect(
        manager
          .getByRole('alert')
          .filter({ hasText: `${kind} unavailable in this context.` })
      ).toBeVisible();
    });
  }

  async function visitAsManager(verify: (manager: Page) => Promise<void>) {
    const manager = await ownerContext.newPage();
    try {
      await prepareOwnerPage(manager);
      await manager.bringToFront();
      await verify(manager);
    } finally {
      await manager.close();
    }
  }
}

async function waitForGroupFeed(feed: Locator) {
  await expect(feed).toBeVisible();
  // Cards can appear while either the first page or pinned posts are pending.
  // Give only that initial subscription window time to reconnect.
  await expect(
    feed.getByRole('status').filter({ hasText: /^Loading feed…$/ })
  ).toBeHidden({ timeout: 45_000 });
}

async function verifyMemberGroupLinks(
  memberContext: BrowserContext,
  prepareMemberPage: (member: Page) => Promise<void>,
  base: string,
  content: Awaited<ReturnType<typeof createContent>>,
  suffix: string,
  phase: (name: string) => void
) {
  for (const kind of ['Form', 'List', 'Poll'] as const) {
    const collection = `${kind.toLowerCase()}s`;
    const title = `Acceptance group ${kind} ${suffix}`;
    phase('shared-group-member-index');
    await visitAsMember(async member => {
      await member.goto(`${base}/${collection}`, {
        waitUntil: 'domcontentloaded',
      });
      await member.waitForURL(url => url.pathname === base && !url.hash);
      const feed = member.getByRole('region', { name: 'Feed', exact: true });
      try {
        await waitForGroupFeed(feed);
        await expect(
          feed.getByRole('heading', { name: title, exact: true })
        ).toBeVisible({ timeout: 30_000 });
      } catch (error) {
        const visible = (locator: ReturnType<Page['getByRole']>) =>
          locator.isVisible().catch(() => false);
        if (!(await visible(feed))) {
          phase('shared-group-member-feed-absent');
        } else if (await visible(feed.getByRole('alert'))) {
          phase('shared-group-member-feed-error');
        } else if (
          await visible(
            feed.getByRole('status').filter({ hasText: /^Loading feed…$/ })
          )
        ) {
          phase(`shared-group-member-feed-loading-${kind.toLowerCase()}`);
        } else if (
          kind === 'Poll' &&
          (await visible(
            feed.getByRole('status').filter({ hasText: /^Loading poll…$/ })
          ))
        ) {
          phase('shared-group-member-poll-loading');
        } else {
          phase(`shared-group-member-feed-missing-${kind.toLowerCase()}`);
        }
        throw error;
      }
      phase(`shared-group-member-${kind.toLowerCase()}`);
      if (kind !== 'Poll') {
        const card = feed.locator('[data-slot="card"]').filter({
          has: member.getByRole('heading', { name: title, exact: true }),
        });
        await card
          .getByRole('button', {
            name: kind === 'Form' ? 'Fill out form' : 'Open list',
            exact: true,
          })
          .click();
        // The link mounts below the loading panel and moves when data arrives.
        // This journey creates an empty list and a form with one question.
        const panelContent =
          kind === 'Form'
            ? card.getByLabel(formQuestion, { exact: true })
            : card
                .getByRole('region', { name: 'List entries', exact: true })
                .getByText('No entries on this page.', { exact: true });
        await expect(panelContent).toBeVisible({ timeout: 30_000 });
        const detailLink = card.getByRole('link', {
          name: `View full ${kind.toLowerCase()}`,
          exact: true,
        });
        await expect(detailLink).toHaveAttribute('href', content[kind]);
        await detailLink.click();
        // The URL can change while the feed still shows the same card title.
        await expect(feed).toBeHidden();
        await expectDetail(member);
        // Confirm the detail route also works on a direct document load.
        await member.reload();
        await expectDetail(member);
      }
    });
    if (kind === 'Poll') {
      // Leave the inline Poll by closing its page before loading Poll detail.
      await visitAsMember(async member => {
        await member.goto(content[kind]);
        await expectDetail(member);
      });
    }

    async function expectDetail(member: Page) {
      await expect(member).toHaveURL(url => url.pathname === content[kind]);
      await expect(
        member.getByRole('heading', { name: title, exact: true })
      ).toBeVisible();
    }
  }
  phase('shared-group-member-management');
  for (const kind of ['Form', 'Poll'] as const) {
    await visitAsMember(async member => {
      await member.goto(`${content[kind]}/settings`);
      await expect(
        member.getByRole('alert').filter({
          hasText: `Current eligible managers can manage this ${kind.toLowerCase()}`,
        })
      ).toBeVisible();
    });
  }

  async function visitAsMember(verify: (member: Page) => Promise<void>) {
    const member = await memberContext.newPage();
    try {
      await prepareMemberPage(member);
      await member.bringToFront();
      await verify(member);
    } finally {
      await member.close();
    }
  }
}

for (const { narrow, journey } of [
  { narrow: false, journey: 'persistence' },
  { narrow: true, journey: 'persistence' },
  { narrow: false, journey: 'Group navigation' },
  { narrow: true, journey: 'Group navigation' },
] as const) {
  test(`shared content ${journey} (${narrow ? 'narrow drawer' : 'desktop dropdown'})`, async ({
    page: ownerPage,
    baseURL,
    browser,
    seeder: memberSeeder,
    authenticatedUser: memberIdentity,
  }, testInfo) => {
    test.setTimeout(300_000);
    let page = ownerPage;
    let memberContext: BrowserContext | undefined;
    const viewport = narrow
      ? { width: 390, height: 844 }
      : { width: 1440, height: 1000 };
    let currentPhase = 'setup';
    const phase = (description: string) => {
      currentPhase = description;
      testInfo.annotations.push({ type: 'suite-phase', description });
    };
    phase(currentPhase);
    fixtureAuthConfig(baseURL);
    const convexUrl =
      process.env.CONVEX_URL || process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!convexUrl || !baseURL)
      throw new Error(
        'Acceptance needs explicit frontend and matching isolated backend URLs.'
      );
    const evidenceRoot =
      process.env.E2E_EVIDENCE_DIR ?? testInfo.outputPath('evidence');
    await mkdir(evidenceRoot, { recursive: true });
    const suffix = randomUUID();
    const email = `shared-content-${suffix}@example.invalid`;
    const username = `accept_${suffix.replaceAll('-', '').slice(0, 20)}`;
    const manifestPath = `${evidenceRoot}/shared-content-fixture-manifest-${narrow ? 'narrow' : 'desktop'}-${suffix}.json`;
    const seeder = new ConvexSeeder();
    const manifest = {
      label: `PR436 shared content ${suffix}`,
      userId: '',
      personId: '',
      eventId: '',
      groupId: '',
      routes: [] as string[],
      pageErrorCount: 0,
      retirement: {
        event: 'not-created',
        group: 'not-created',
        account: 'not-created',
        fixtureRecords: 'pending',
      },
    };
    let client: ConvexHttpClient | undefined;
    let eventId: Id<'events'> | undefined;
    let groupId: Id<'groups'> | undefined;
    async function prepareOwnerPage(owner: Page) {
      // Routing disables Playwright's HTTP cache. The isolated production app
      // has no Vercel preview toolbar, so leave its requests unintercepted.
      if (testInfo.config.metadata.isolatedProductionStack !== true)
        await owner.route('https://vercel.live/_next-live/feedback/**', route =>
          route.abort('blockedbyclient')
        );
      await watchPageErrors(owner);
      await owner.setViewportSize(viewport);
    }
    async function replaceOwnerPage() {
      const ownerContext = page.context();
      await page.close();
      page = await ownerContext.newPage();
      await prepareOwnerPage(page);
      await page.bringToFront();
      return page;
    }
    let firstPageError:
      | {
          category: string;
          phase: string;
          route: string;
          shellMask?: Awaited<ReturnType<typeof observeHydrationShell>>;
          callSite?: ReturnType<typeof observeHydrationCallSite>;
        }
      | undefined;
    const watchPageErrors = async (observedPage: Page) => {
      const shellMask =
        testInfo.retry === 0 &&
        testInfo.config.metadata.hydrationDiagnostics === true &&
        testInfo.project.name === 'chromium' &&
        baseURL
          ? await observeHydrationShell(observedPage, new URL(baseURL).origin)
          : undefined;
      const takeRegion =
        (process.env.GROUPI_HYDRATION_DIAGNOSTIC === '1' ||
          (testInfo.retry > 0 &&
            testInfo.config.metadata.hydrationDiagnostics === true)) &&
        testInfo.project.name === 'chromium' &&
        baseURL
          ? await observeHydrationRegion(observedPage, new URL(baseURL).origin)
          : undefined;
      observedPage.on('pageerror', error => {
        manifest.pageErrorCount++;
        const category = pageErrorCategory(error);
        const region = takeRegion?.();
        firstPageError ??= {
          category:
            category === 'page-hydration-html' && region
              ? `${category}-${region}`
              : category,
          phase: currentPhase,
          route: pageErrorRoute(observedPage.url()),
          shellMask,
          callSite:
            category.startsWith('page-hydration') &&
            testInfo.config.metadata.hydrationDiagnostics === true &&
            baseURL
              ? observeHydrationCallSite(error.stack, new URL(baseURL).origin)
              : undefined,
        };
      });
    };
    await prepareOwnerPage(page);
    try {
      manifest.retirement.account = 'creating';
      const session = await seeder.createTestSession({
        email,
        name: 'Isolated shared content acceptance',
        username,
      });
      if (!session.personId)
        throw new Error('The fixture did not create an application profile.');
      manifest.retirement.account = 'pending';
      manifest.userId = session.userId;
      manifest.personId = session.personId;
      await authenticateFixture(
        page,
        baseURL,
        { userId: session.userId, email },
        seeder,
        '/events'
      );
      await waitForEventsLayout(page);
      const tokenResponse = await page.request.get(
        new URL('/api/auth/convex/token', baseURL).href,
        { maxRedirects: 0 }
      );
      if (!tokenResponse.ok())
        throw new Error('The fixture application token is unavailable.');
      const { token } = await tokenResponse.json();
      if (typeof token !== 'string')
        throw new Error('The fixture application token is unavailable.');
      client = new ConvexHttpClient(convexUrl);
      client.setAuth(token);
      const notificationSettings = await client.query(
        api.settings.queries.getNotificationSettings,
        {}
      );
      if (notificationSettings.notificationMethods.length)
        throw new Error(
          'Fixture accounts must have no external notification methods.'
        );

      manifest.retirement.event = 'creating';
      const event = await seeder.createEvent({
        creatorPersonId: session.personId,
        title: manifest.label,
      });
      eventId = event.eventId as Id<'events'>;
      manifest.eventId = eventId;
      manifest.retirement.event = 'pending';
      manifest.retirement.group = 'creating';
      groupId = await client.mutation(api.groups.mutations.createGroup, {
        name: manifest.label,
      });
      manifest.groupId = groupId;
      manifest.retirement.group = 'pending';
      const addon = { eventId, addonType: 'bring-list' };
      const key = `claims:${session.personId}`;
      await client.mutation(api.addons.mutations.enableAddon, {
        ...addon,
        config: {
          items: [{ id: 'chips', name: 'Acceptance chips', quantity: 3 }],
        },
      });
      await client.mutation(api.addons.mutations.setAddonData, {
        ...addon,
        key,
        data: { chips: 2 },
      });
      const legacy = {
        config: await client.query(api.addons.queries.getAddonConfig, addon),
        claim: await client.query(api.addons.queries.getAddonDataByKey, {
          ...addon,
          key,
        }),
      };
      if (journey === 'persistence')
        await createContent(
          page,
          replaceOwnerPage,
          `/event/${eventId}`,
          'event',
          narrow,
          suffix,
          manifest.routes,
          phase
        );
      const groupContent = await createContent(
        page,
        replaceOwnerPage,
        `/groups/${groupId}`,
        'group',
        narrow,
        suffix,
        manifest.routes,
        phase,
        journey === 'persistence'
      );
      if (journey === 'Group navigation') {
        phase('shared-group-navigation');
        const ownerContext = page.context();
        await page.close();
        // Authenticate the member only when needed. Keep the verified landing
        // page alive until its own context has obtained the application token.
        memberContext = await browser.newContext({ serviceWorkers: 'block' });
        const landing = await memberContext.newPage();
        await authenticateFixture(
          landing,
          baseURL,
          memberIdentity,
          memberSeeder,
          '/events'
        );
        await waitForEventsLayout(landing);
        const memberToken = await landing.request.get(
          new URL('/api/auth/convex/token', baseURL).href,
          { maxRedirects: 0 }
        );
        await landing.close();
        if (!memberToken.ok())
          throw new Error('Group member fixture token is unavailable.');
        const memberAuth = await memberToken.json();
        if (typeof memberAuth.token !== 'string' || !memberIdentity.personId)
          throw new Error('Group member fixture is unavailable.');
        const memberClient = new ConvexHttpClient(convexUrl);
        memberClient.setAuth(memberAuth.token);
        // DND keeps this ordinary Group invitation in-app.
        await memberClient.mutation(api.presence.setStatus, {
          status: 'DO_NOT_DISTURB',
        });
        const { inviteId } = await client.mutation(
          api.groupInvites.mutations.sendGroupInvite,
          {
            groupId,
            inviteePersonId: memberIdentity.personId as Id<'persons'>,
          }
        );
        await memberClient.mutation(
          api.groupInvites.mutations.acceptGroupInvite,
          { inviteId }
        );
        const memberGroup = await memberClient.query(
          api.groups.queries.getGroup,
          { groupId }
        );
        expect(memberGroup?.viewerRole).toBe('MEMBER');
        phase('shared-group-member-feed-api');
        const { page: memberFeed } = await memberClient.query(
          api.contentFeed.queries.list,
          { groupId, paginationOpts: { numItems: 12, cursor: null } }
        );
        for (const [kind, path] of Object.entries(groupContent)) {
          expect(memberFeed).toContainEqual(
            expect.objectContaining({
              id: path.split('/').at(-1),
              kind: kind.toUpperCase(),
            })
          );
        }
        const groupBase = `/groups/${groupId}`;
        // Each manager URL starts in a new page in the same signed-in context.
        await verifyManagerGroupLinks(
          ownerContext,
          prepareOwnerPage,
          groupBase,
          `/event/${eventId}`,
          groupContent,
          suffix,
          phase
        );

        await verifyMemberGroupLinks(
          memberContext,
          async member => {
            await watchPageErrors(member);
            await member.setViewportSize(viewport);
          },
          groupBase,
          groupContent,
          suffix,
          phase
        );

        page = await ownerContext.newPage();
        await prepareOwnerPage(page);
      }
      await page.bringToFront();
      phase('shared-legacy');
      expect({
        config: await client.query(api.addons.queries.getAddonConfig, addon),
        claim: await client.query(api.addons.queries.getAddonDataByKey, {
          ...addon,
          key,
        }),
      }).toEqual(legacy);
      await page.goto(`/event/${eventId}/addon/bring-list`);
      await expect(
        page.getByText('Acceptance chips', { exact: true })
      ).toBeVisible();
      expect(
        await client.query(api.addons.queries.getAddonData, addon)
      ).toEqual([legacy.claim]);
      if (journey === 'persistence') {
        phase('shared-revisit-event-feed');
        // Use the Bring List return link once Event access is resolved.
        await page
          .getByRole('link', { name: manifest.label, exact: true })
          .and(page.locator(`a[href="/event/${eventId}"]`))
          .click();
        await expect(page).toHaveURL(
          url => url.pathname === `/event/${eventId}`
        );
        await expect(
          page
            .getByTestId('post-card')
            .filter({ hasText: `Acceptance event Post ${suffix}` })
        ).toBeVisible();
        phase('shared-revisit-group-feed');
        // Retire the Event subscriptions before opening the saved Group feed.
        page = await replaceOwnerPage();
        await page.goto(`/groups/${groupId}`, {
          waitUntil: 'domcontentloaded',
        });
        await expect(page).toHaveURL(
          url => url.pathname === `/groups/${groupId}`
        );
        const feed = page.getByRole('region', { name: 'Feed', exact: true });
        await waitForGroupFeed(feed);
        await expect(
          feed.getByRole('link', {
            name: `Acceptance group Post ${suffix}`,
            exact: true,
          })
        ).toBeVisible();
      }
      phase(firstPageError?.phase ?? 'shared-page-health');
      if (firstPageError) {
        const mask = firstPageError.shellMask?.();
        testInfo.annotations.push(
          {
            type: 'suite-error-category',
            description:
              firstPageError.category === 'page-hydration-html' && mask
                ? `${firstPageError.category}-dom-${mask}`
                : firstPageError.category,
          },
          { type: 'suite-error-route', description: firstPageError.route }
        );
        if (firstPageError.callSite)
          testInfo.annotations.push({
            type: 'suite-hydration-call-site',
            description: firstPageError.callSite,
          });
      }
      expect(manifest.pageErrorCount).toBe(0);
    } finally {
      try {
        await memberContext?.close();
      } finally {
        await retireFixtures();
      }
    }

    async function retireFixtures() {
      // Retire only IDs created by this invocation using normal canonical APIs.
      // If retirement fails, preserve accounts and the exact manifest for root
      // recovery rather than hiding orphaned feature data behind legacy cleanup.
      await page.goto('/events').catch(() => undefined);
      let retirementFailed = Object.values(manifest.retirement).includes(
        'creating'
      );
      for (const kind of ['event', 'group', 'account'] as const)
        if (manifest.retirement[kind] === 'creating')
          manifest.retirement[kind] = 'unconfirmed';
      if (client && eventId) {
        try {
          const result = await client.mutation(
            api.events.mutations.deleteEvent,
            { eventId }
          );
          if (result?.success !== true)
            throw new Error('Event retirement did not confirm success.');
          manifest.retirement.event = 'deleted';
        } catch {
          manifest.retirement.event = 'unconfirmed';
          retirementFailed = true;
        }
      }
      if (client && groupId) {
        try {
          await client.mutation(api.groups.mutations.deleteGroup, { groupId });
          manifest.retirement.group = 'deleted';
        } catch {
          manifest.retirement.group = 'unconfirmed';
          retirementFailed = true;
        }
      }
      if (!retirementFailed && manifest.userId) {
        try {
          if (!client)
            throw new Error(
              'Authenticated fixture account retirement is unavailable.'
            );
          const result = await client.mutation(
            api.users.mutations.deleteUserAccount,
            { confirmation: username }
          );
          if (result?.success !== true)
            throw new Error('Account retirement did not confirm success.');
          manifest.retirement.account = 'deleted';
        } catch {
          manifest.retirement.account = 'unconfirmed';
          retirementFailed = true;
        }
      } else if (retirementFailed)
        manifest.retirement.account = 'retained-for-recovery';
      try {
        const receipt = await seeder.cleanup();
        if (receipt)
          await testInfo.attach('fixture-cleanup', {
            body: JSON.stringify(receipt),
            contentType: 'application/json',
          });
        manifest.retirement.fixtureRecords = 'deleted';
      } catch {
        manifest.retirement.fixtureRecords = 'unconfirmed';
        retirementFailed = true;
      }
      const manifestBody = JSON.stringify(manifest, null, 2);
      await writeFile(manifestPath, manifestBody, { mode: 0o600 });
      await testInfo.attach('shared-content-fixture-manifest', {
        path: manifestPath,
        contentType: 'application/json',
      });
      if (retirementFailed)
        throw new Error(
          'Fixture retirement is unconfirmed; retain the attached ID-only manifest for recovery.'
        );
    }
  });
}
