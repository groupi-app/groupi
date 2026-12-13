import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { act, createElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { DiscordDmCard } from './discord-dm-card';

const fixture = vi.hoisted(() => ({
  accounts: [] as { id: string; discordUserId: string }[],
  linkSocial: vi.fn(async () => ({})),
  testDelivery: vi.fn(async () => ({ success: true })),
}));

vi.unmock('@groupi/shared/hooks');
vi.mock('convex/react', () => ({
  useAction: () => fixture.testDelivery,
  useMutation: () => vi.fn(),
  useQuery: () => ({
    status: 'off',
    accounts: fixture.accounts,
    types: ['EVENT_REMINDER', 'DATE_CHOSEN', 'DATE_CHANGED', 'DATE_RESET'],
  }),
}));
vi.mock('convex/_generated/api', () => ({
  api: { notifications: { discordDm: {} } },
}));
vi.mock('../../lib/auth-client', () => ({ authClient: fixture }));
vi.mock('../ui/switch', () => ({ Switch: 'Switch' }));

const require = createRequire(import.meta.url);
interface RenderedNode {
  type: unknown;
  props: Record<string, unknown>;
}
interface Mounted {
  root: { findAll: (test: (node: RenderedNode) => boolean) => RenderedNode[] };
  unmount: () => void;
}
const renderer = require(
  require.resolve('react-test-renderer', {
    paths: [
      dirname(require.resolve('@testing-library/react-native/package.json')),
    ],
  })
) as { create: (element: ReactNode) => Mounted };

it('links on mobile and waits for explicit test-and-enable consent after linking', async () => {
  let mounted!: Mounted;
  await act(async () => {
    mounted = renderer.create(createElement(DiscordDmCard));
  });
  const link = mounted.root.findAll(
    node => node.type === 'Text' && node.props.children === 'Link Discord'
  )[0];
  expect(link).toBeDefined();
  const connect = mounted.root.findAll(node => node.type === 'Pressable')[0];
  await act(async () => (connect.props.onPress as () => void)());
  expect(fixture.linkSocial).toHaveBeenCalledWith({
    provider: 'discord',
    callbackURL: '/callback?returnTo=%2Fsettings%2Fnotifications',
  });
  expect(fixture.testDelivery).not.toHaveBeenCalled();
  await act(async () => mounted.unmount());

  fixture.accounts = [{ id: 'linked-discord', discordUserId: '1234567890' }];
  await act(async () => {
    mounted = renderer.create(createElement(DiscordDmCard));
  });
  const reminder = mounted.root.findAll(
    node =>
      node.type === 'Switch' &&
      node.props.accessibilityLabel === 'Event reminders'
  )[0];
  expect(reminder.props.checked).toBe(true);
  expect(fixture.testDelivery).not.toHaveBeenCalled();
  const submit = mounted.root.findAll(node => node.type === 'Pressable')[0];
  await act(async () => (submit.props.onPress as () => void)());
  expect(fixture.testDelivery).toHaveBeenCalledWith({
    linkedAccountId: 'linked-discord',
    types: ['EVENT_REMINDER', 'DATE_CHOSEN', 'DATE_CHANGED', 'DATE_RESET'],
  });
  await act(async () => mounted.unmount());
});
