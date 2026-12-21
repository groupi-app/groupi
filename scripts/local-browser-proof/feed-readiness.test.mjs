import assert from 'node:assert/strict';
import test from 'node:test';
import { waitForFeed } from '../../packages/web/e2e/helpers/feed-readiness.ts';

function scenario({
  stalled = true,
  persists = false,
  alert = false,
  changed = false,
  detached = false,
  visible = true,
} = {}) {
  const base = '/groups/example';
  let url = 'https://fixture.invalid' + base;
  let reloads = 0;
  const waits = [];
  const page = {
    url: () => url,
    async reload(options) {
      assert.equal(options.waitUntil, 'domcontentloaded');
      reloads++;
    },
  };
  const loader = {
    isVisible: async () => visible,
    async waitFor({ state, timeout }) {
      assert.equal(state, 'hidden');
      waits.push(timeout);
      if (changed) url += '/settings';
      if (detached) throw new Error('Page closed');
      if (reloads ? persists : stalled)
        throw Object.assign(new Error('Feed pending'), {
          name: 'TimeoutError',
        });
    },
  };
  const feed = {
    isVisible: async () => true,
    waitFor: async options => assert.equal(options.state, 'visible'),
    getByRole(role) {
      if (role === 'alert') return { count: async () => Number(alert) };
      assert.equal(role, 'status');
      return {
        filter: ({ hasText }) => {
          assert.match('Loading feed…', hasText);
          return loader;
        },
      };
    },
  };
  return {
    run: () => waitForFeed(page, base, feed),
    reloads: () => reloads,
    waits,
  };
}

test('a settled feed is never reloaded to find missing content', async () => {
  const feed = scenario({ stalled: false });
  await feed.run();
  assert.equal(feed.reloads(), 0);
});

test('a stalled initial subscription gets one bounded recovery', async () => {
  const feed = scenario();
  await feed.run();
  assert.equal(feed.reloads(), 1);
  assert.deepEqual(feed.waits, [15000, 30000]);
  const stuck = scenario({ persists: true });
  await assert.rejects(stuck.run(), /Feed pending/);
  assert.equal(stuck.reloads(), 1);
});

test('navigation, alerts, detached pages and vanished spinners cannot trigger recovery', async () => {
  for (const input of [
    { changed: true },
    { alert: true },
    { detached: true },
    { visible: false },
    { stalled: false, alert: true },
  ]) {
    const feed = scenario(input);
    await assert.rejects(feed.run());
    assert.equal(feed.reloads(), 0);
  }
});
