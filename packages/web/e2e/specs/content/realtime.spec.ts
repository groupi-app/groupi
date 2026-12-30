import { ConvexHttpClient } from 'convex/browser';
import { anyApi } from 'convex/server';
import { listEntryRequestId } from '@groupi/shared/utils';
import type { Page, WebSocketRoute } from '@playwright/test';
import type { api as generatedApi } from '../../../../../convex/_generated/api';
import type { Id } from '../../../../../convex/_generated/dataModel';
import {
  test as base,
  expect,
  generateTestEmail,
  generateTestUsername,
} from '../../fixtures/base.fixture';
import {
  authenticateFixture,
  fixtureAuthConfig,
} from '../../helpers/fixture-auth';
import { realtimeFeedPhase } from '../../helpers/realtime-feed';

const api = anyApi as unknown as typeof generatedApi;

async function clientFor(page: Page, origin: string, url: string) {
  try {
    const response = await page.request.get(origin + '/api/auth/convex/token', {
      maxRedirects: 0,
    });
    if (!response.ok()) {
      // Only the allowlisted category may leave the isolated stack.
      const status = response.status();
      test.info().annotations.push({
        type: 'suite-error-category',
        description:
          status === 401 || status === 403
            ? 'backend-auth'
            : status === 429
              ? 'backend-rate-limit'
              : status >= 500
                ? 'backend-http-server'
                : 'backend-http-other',
      });
      throw new Error();
    }
    const { token } = await response.json();
    if (typeof token !== 'string' || !token) throw new Error();
    const client = new ConvexHttpClient(url, { logger: false });
    client.setAuth(token);
    return client;
  } catch {
    throw new Error('Could not authenticate the local Convex client');
  }
}

// Cut the live transport and reject reconnects until explicitly restored.
async function controlConnection(page: Page, apiOrigin: string) {
  let disconnected = false;
  let socket: WebSocketRoute | undefined;
  let connections = 0;
  const target = new URL(apiOrigin);
  await page.routeWebSocket(
    url =>
      url.protocol === 'ws:' &&
      url.host === target.host &&
      url.pathname.endsWith('/sync'),
    async route => {
      if (disconnected) {
        await route.close();
        return;
      }
      socket = route;
      route.connectToServer();
      connections++;
    }
  );
  return {
    async disconnect() {
      expect(socket).toBeDefined();
      disconnected = true;
      await socket?.close();
    },
    async reconnect() {
      const previous = connections;
      disconnected = false;
      await expect
        .poll(() => connections, { timeout: 25_000 })
        .toBeGreaterThan(previous);
    },
  };
}

type Session = { page: Page; client: ConvexHttpClient };
type Collaboration = {
  owner: Session;
  member: Session;
  eventId: Id<'events'>;
  eventUrl: string;
  membershipId: Id<'memberships'>;
  connection: Awaited<ReturnType<typeof controlConnection>>;
};

const test = base.extend<{ collaboration: Collaboration }>({
  collaboration: async (
    { browser, baseURL, seeder, authenticatedPage, authenticatedUser },
    provide
  ) => {
    const { origin, api: apiOrigin } = fixtureAuthConfig(baseURL);
    // Finish the owner handshake before opening the second browser session.
    // Only setup is sequential. Both live subscriptions still run together.
    const ownerClient = await clientFor(authenticatedPage, origin, apiOrigin);
    const context = await browser.newContext({ serviceWorkers: 'block' });
    try {
      const page = await context.newPage();
      const connection = await controlConnection(page, apiOrigin);
      const email = generateTestEmail('realtime');
      const member = await seeder.createTestSession({
        email,
        name: 'Collaboration participant',
        username: generateTestUsername('collaboration'),
      });
      await authenticateFixture(
        page,
        baseURL,
        { email, userId: member.userId },
        seeder,
        '/events'
      );
      if (!authenticatedUser.personId || !member.personId)
        throw new Error('The collaboration fixtures require two profiles.');
      const memberClient = await clientFor(page, origin, apiOrigin);
      const event = await seeder.createEvent({
        creatorPersonId: authenticatedUser.personId,
        title: 'Collaboration Event',
        chosenDateTime: Date.now() + 86_400_000,
      });
      const membership = await seeder.addMembership({
        personId: member.personId,
        eventId: event.eventId,
      });
      await provide({
        owner: { page: authenticatedPage, client: ownerClient },
        member: { page, client: memberClient },
        eventId: event.eventId as Id<'events'>,
        eventUrl: `${origin}/event/${event.eventId}`,
        membershipId: membership.membershipId as Id<'memberships'>,
        connection,
      });
    } finally {
      await context.close();
    }
  },
});

test.use({ trace: 'off', video: 'off', screenshot: 'off' });
test.describe.configure({ timeout: 90_000 });

test('a second session sees an incoming vote without refresh', async ({
  collaboration,
}) => {
  const { owner, member, eventId, eventUrl } = collaboration;
  const title = 'Choose our meeting spot';
  const toolId = await owner.client.mutation(
    api.eventContent.mutations.createPoll,
    {
      eventId,
      title,
      mode: 'SINGLE',
      options: [
        { id: 'park', label: 'Park' },
        { id: 'cafe', label: 'Café' },
      ],
      resultsVisibility: 'MEMBERS',
    }
  );
  const route = `${eventUrl}/polls/${toolId}`;
  // The fixture opened the member tab last. Activate the observer before
  // mounting its authenticated Poll query and results subscription.
  await owner.page.bringToFront();
  await owner.page.goto(route, { waitUntil: 'domcontentloaded' });
  await expect(
    owner.page.getByRole('heading', { name: title, exact: true })
  ).toBeVisible();
  await owner.page
    .getByRole('button', { name: 'View poll results', exact: true })
    .click();
  const park = owner.page.getByRole('progressbar', {
    name: 'Park: votes on this page',
  });
  await expect(park).toHaveAttribute('aria-valuenow', '0');
  await member.page.goto(route);
  await member.page.getByRole('radio', { name: 'Park', exact: true }).check();
  await expect(
    member.page.getByText('Vote saved.', { exact: true })
  ).toBeVisible();
  await expect(park).toHaveAttribute(
    'aria-valuetext',
    '1 of 1 votes on this page'
  );
  await test.step('Verify stored vote after a separate reload', async () => {
    await member.page.reload();
    await expect(
      member.page.getByRole('radio', { name: 'Park', exact: true })
    ).toBeChecked();
  });
});

test('open Event feed and discussion receive posts, edits, pins and replies', async ({
  collaboration,
}, testInfo) => {
  const { owner, member, eventId, eventUrl } = collaboration;
  // The empty feed signals subscription readiness without waiting for images.
  await member.page.goto(eventUrl, { waitUntil: 'domcontentloaded' });
  try {
    await expect(
      member.page.getByText('Nothing has been shared yet.', { exact: true })
    ).toBeVisible();
  } catch (error) {
    testInfo.annotations.push({
      type: 'suite-phase',
      description: await realtimeFeedPhase(member.page, eventUrl),
    });
    throw error;
  }
  const title = 'Collaboration thread';
  const card = member.page.getByTestId('post-card').filter({ hasText: title });
  await expect(card).toHaveCount(0);
  const { postId } = await owner.client.mutation(
    api.posts.mutations.createPost,
    {
      eventId,
      title,
      content: 'Meet by the entrance.',
    }
  );
  await expect(card).toBeVisible();
  const edited = 'Meet by the north entrance.';
  await owner.client.mutation(api.posts.mutations.updatePost, {
    postId,
    content: edited,
  });
  await expect(card.getByText(edited, { exact: true })).toBeVisible();
  await owner.client.mutation(api.posts.mutations.setPinned, {
    postId,
    pinned: true,
    expectedRevision: 0,
  });
  await expect(card.getByLabel('Pinned post')).toBeVisible();
  await card.click();
  await expect(
    member.page.getByRole('heading', { name: title, exact: true })
  ).toBeVisible();
  const reply = 'I will be there early.';
  await owner.client.mutation(api.replies.mutations.createReply, {
    postId,
    text: reply,
  });
  await expect(member.page.getByText(reply, { exact: true })).toBeVisible();
  await test.step('Verify stored edit and reply after a separate reload', async () => {
    await member.page.reload({ waitUntil: 'domcontentloaded' });
    await expect(member.page.getByText(edited, { exact: true })).toBeVisible();
    await expect(member.page.getByText(reply, { exact: true })).toBeVisible();
  });
});

test('only one session can claim the final Bring List quantity', async ({
  collaboration,
}, testInfo) => {
  const phase = (description: string) =>
    testInfo.annotations.push({ type: 'suite-phase', description });
  phase('bring-create');
  const { owner, member, eventId, eventUrl } = collaboration;
  const toolId = await owner.client.mutation(
    api.eventContent.mutations.createList,
    {
      eventId,
      title: 'Bring one lantern',
      listType: 'BRING',
      resultsVisibility: 'MEMBERS',
    }
  );
  const { entryId } = await owner.client.mutation(
    api.groupLists.mutations.addEntry,
    {
      toolId,
      version: 1,
      requestId: listEntryRequestId(),
      text: 'Lantern',
      quantity: 1,
    }
  );
  phase('bring-before-claim');
  for (const { page } of [owner, member]) {
    await page.bringToFront();
    await page.goto(`${eventUrl}/lists/${toolId}`);
    await expect(
      page.getByText('0 / 1 claimed', { exact: true })
    ).toBeVisible();
  }
  const args = {
    toolId,
    entryId,
    version: 1,
    expectedClaimRevision: 0,
    quantity: 1,
  };
  phase('bring-compete');
  const attempts = await Promise.allSettled(
    [owner, member].map(({ client }) =>
      client.mutation(api.groupLists.mutations.setBringClaim, args)
    )
  );
  expect(attempts.map(result => result.status).sort()).toEqual([
    'fulfilled',
    'rejected',
  ]);
  for (const result of attempts) {
    if (result?.status === 'rejected')
      expect(result.reason).toMatchObject({
        data: {
          code: 'CONFLICT',
          message: 'Not enough items remain to claim this quantity.',
        },
      });
  }
  phase('bring-after-claim');
  for (const [index, { page }] of [owner, member].entries()) {
    const result = attempts[index];
    await expect(
      page.getByText('1 / 1 claimed', { exact: true })
    ).toBeVisible();
    await expect(page.getByLabel('Your claim for Lantern')).toHaveText(
      result?.status === 'fulfilled' ? '1' : '0'
    );
    await expect(
      page.getByRole('button', { name: 'Claim more Lantern' })
    ).toBeDisabled();
  }
});

test('a queued list entry appears once after reconnect and survives reload', async ({
  collaboration,
}) => {
  const { owner, member, eventId, eventUrl, connection } = collaboration;
  const toolId = await owner.client.mutation(
    api.eventContent.mutations.createList,
    {
      eventId,
      title: 'Packing list',
      addPolicy: 'PARTICIPANTS',
      resultsVisibility: 'MEMBERS',
    }
  );
  const route = `${eventUrl}/lists/${toolId}`;
  // Let the observer render its live entries before activating the writer.
  await owner.page.bringToFront();
  await owner.page.goto(route, { waitUntil: 'domcontentloaded' });
  // The observer's first authenticated subscription can take a reconnect cycle.
  // Keep the normal assertion budget for every subsequent live update.
  await expect(
    owner.page.getByRole('heading', { name: 'Packing list', exact: true })
  ).toBeVisible({ timeout: 25_000 });
  await expect(
    owner.page.getByText('No entries on this page.', { exact: true })
  ).toBeVisible();
  await member.page.bringToFront();
  await member.page.goto(route, { waitUntil: 'domcontentloaded' });
  const editor = member.page.getByLabel('New entry', { exact: true });
  const entry = 'Paper maps';
  await editor.fill(entry);
  await connection.disconnect();
  await member.page
    .getByRole('button', { name: 'Add entry', exact: true })
    .click();
  await expect(editor).toBeDisabled();
  const readEntries = () =>
    owner.client.query(api.groupLists.queries.listEntries, {
      toolId,
      paginationOpts: { numItems: 10, cursor: null },
    });
  expect((await readEntries()).page).toHaveLength(0);
  await connection.reconnect();
  await expect(editor).toHaveValue('');
  await owner.page.bringToFront();
  await expect(owner.page.getByText(entry, { exact: true })).toHaveCount(1);
  expect((await readEntries()).page.map(row => row.text)).toEqual([entry]);
  await test.step('Verify stored entry after a separate reload', async () => {
    await owner.page.reload();
    await expect(owner.page.getByText(entry, { exact: true })).toHaveCount(1);
  });
});

test('membership revocation removes open content and survives reconnect', async ({
  collaboration,
}) => {
  const { owner, member, eventId, eventUrl, membershipId, connection } =
    collaboration;
  const title = 'Private discussion';
  const { postId } = await owner.client.mutation(
    api.posts.mutations.createPost,
    {
      eventId,
      title,
      content: 'Current private message.',
    }
  );
  await member.page.goto(`${eventUrl}/post/${postId}`);
  const heading = member.page.getByRole('heading', {
    name: title,
    exact: true,
  });
  await expect(heading).toBeVisible();
  await owner.client.mutation(api.events.mutations.removeMember, {
    membershipId,
  });
  await expect(heading).toBeHidden();
  const reply = { postId, text: 'Reply from removed participant' };
  await expect(
    member.client.mutation(api.replies.mutations.createReply, reply)
  ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  await connection.disconnect();
  await connection.reconnect();
  const updated = 'New private message after reconnection.';
  await owner.client.mutation(api.posts.mutations.updatePost, {
    postId,
    content: updated,
  });
  await expect(
    member.client.query(api.posts.queries.getPostDetail, { postId })
  ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  await expect(member.page.getByText(updated, { exact: true })).toHaveCount(0);
  await expect(heading).toBeHidden();
});
