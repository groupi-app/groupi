import assert from 'node:assert/strict';
import test from 'node:test';
import { realtimeFeedPhase } from '../../packages/web/e2e/helpers/realtime-feed.ts';

const eventUrl = 'https://fixture.invalid/event/private';

test('failed empty feed observations disclose only a fixed phase', async () => {
  for (const [markers, state] of [
    [[], 'absent'],
    [['Redirecting to events…'], 'redirected'],
    [['Loading event…'], 'event-loading'],
    [['Access Denied'], 'event-error'],
    [['section#posts'], 'other'],
    [['section#posts', 'Loading feed…'], 'loading'],
    [
      ['section#posts', 'The feed is unavailable. Access may have changed.'],
      'error',
    ],
    [['section#posts', ':scope > ul > li'], 'nonempty'],
  ]) {
    const locator = marker => ({
      count: async () => Number(markers.includes(marker)),
      getByText: locator,
      locator,
    });
    const page = {
      url: () => eventUrl,
      locator,
      getByText: locator,
      getByRole: (_, { name }) =>
        locator(markers.find(text => name.test(text))),
    };
    assert.equal(
      await realtimeFeedPhase(page, eventUrl),
      'realtime-feed-' + state
    );
  }
});

test('redirects and closed pages never expose details', async () => {
  const redirected = { url: () => 'https://private.invalid/token' };
  assert.equal(
    await realtimeFeedPhase(redirected, eventUrl),
    'realtime-feed-redirected'
  );
  const closed = {
    url: () => {
      throw new Error(eventUrl);
    },
  };
  assert.equal(
    await realtimeFeedPhase(closed, eventUrl),
    'realtime-feed-unavailable'
  );
});

test('a stalled observation is bounded', { timeout: 2000 }, async () => {
  const stalled = {
    url: () => eventUrl,
    count: () => new Promise(() => {}),
    getByText: () => stalled,
    getByRole: () => stalled,
    locator: () => stalled,
  };
  assert.equal(
    await realtimeFeedPhase(stalled, eventUrl),
    'realtime-feed-unavailable'
  );
});
