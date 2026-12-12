import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { act, createElement, type ReactNode } from 'react';
import { ConvexProvider, ConvexReactClient } from 'convex/react';
import { getFunctionName } from 'convex/server';
import { afterEach, expect, it, vi } from 'vitest';
import type { Id } from 'convex/_generated/dataModel';
import { GroupEventCreationPolicy } from './group-event-creation-policy';

vi.unmock('react');
vi.unmock('convex/react');
vi.unmock('convex/_generated/api');
vi.mock('uniwind', () => ({
  withUniwind: (component: unknown) => component,
  useCSSVariable: () => 'transparent',
}));

const require = createRequire(import.meta.url);
interface Node {
  type: unknown;
  props: Record<string, unknown>;
}
interface Mounted {
  root: { findAll: (test: (node: Node) => boolean) => Node[] };
  unmount: () => void;
}
const renderer = require(
  require.resolve('react-test-renderer', {
    paths: [
      dirname(require.resolve('@testing-library/react-native/package.json')),
    ],
  })
) as { create: (element: ReactNode) => Mounted };
const clients: ConvexReactClient[] = [];
const mountedScreens: Mounted[] = [];
const groupId = 'policy-group' as Id<'groups'>;
afterEach(async () => {
  await act(async () =>
    mountedScreens.splice(0).forEach(screen => screen.unmount())
  );
  await Promise.all(clients.splice(0).map(client => client.close()));
});

async function fixture({ owner = true, loading = false } = {}) {
  const client = new ConvexReactClient('https://fixture.convex.cloud', {
    unsavedChangesWarning: false,
  });
  clients.push(client);
  let context = { policy: 'MANAGERS', canCreate: true, canManagePolicy: owner };
  const listeners = new Set<() => void>();
  const watch = vi.spyOn(client, 'watchQuery').mockImplementation(() => ({
    onUpdate: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    journal: () => undefined,
    localQueryResult: () => (loading ? undefined : context),
  }));
  const mutation = vi.spyOn(client, 'mutation').mockResolvedValue(null);
  let mounted!: Mounted;
  await act(async () => {
    mounted = renderer.create(
      createElement(
        ConvexProvider,
        { client },
        createElement(GroupEventCreationPolicy, { groupId })
      )
    );
  });
  mountedScreens.push(mounted);
  const control = (label: string) =>
    mounted.root.findAll(
      node =>
        node.type === 'Pressable' && node.props.accessibilityLabel === label
    )[0];
  return {
    mounted,
    control,
    mutation,
    watch,
    publish: (policy: string) => {
      context = { ...context, policy };
      listeners.forEach(listener => listener());
    },
  };
}

it('selects an owner creation policy through the canonical mutation and reflects the saved subscription', async () => {
  const f = await fixture();
  expect(
    f.control('Managers only can create Group Events').props.accessibilityState
  ).toMatchObject({ checked: true });
  expect(getFunctionName(f.watch.mock.calls[0][0])).toBe(
    'groupEvents/queries:getCreationContext'
  );
  f.mutation.mockImplementationOnce(async () => {
    f.publish('MEMBERS');
    return null;
  });
  await act(async () => {
    await (
      f.control('All members can create Group Events').props
        .onPress as () => Promise<void>
    )();
  });
  expect(getFunctionName(f.mutation.mock.calls[0][0])).toBe(
    'groupEvents/mutations:setCreationPolicy'
  );
  expect(f.mutation.mock.calls[0][1]).toEqual({ groupId, policy: 'MEMBERS' });
  expect(
    f.control('All members can create Group Events').props.accessibilityState
  ).toMatchObject({ checked: true });
  expect(
    f.mounted.root.findAll(
      node => node.props.children === 'Creation policy saved.'
    )
  ).not.toHaveLength(0);
});

it('keeps both options disabled during saving and permits retry after failure', async () => {
  const f = await fixture();
  let reject!: (error: Error) => void;
  f.mutation.mockImplementationOnce(
    () =>
      new Promise<never>((_, fail) => {
        reject = fail;
      })
  );
  let request!: Promise<void>;
  await act(async () => {
    request = (
      f.control('All members can create Group Events').props
        .onPress as () => Promise<void>
    )();
  });
  expect(
    f.control('Managers only can create Group Events').props.disabled
  ).toBe(true);
  expect(f.control('All members can create Group Events').props.disabled).toBe(
    true
  );
  await act(async () => {
    reject(new Error('Owner changed'));
    await request;
  });
  expect(f.control('All members can create Group Events').props.disabled).toBe(
    false
  );
  expect(
    f.control('Managers only can create Group Events').props.accessibilityState
  ).toMatchObject({ checked: true });
  expect(
    f.mounted.root.findAll(node => node.props.accessibilityRole === 'alert')
  ).not.toHaveLength(0);
  await act(async () => {
    await (
      f.control('All members can create Group Events').props
        .onPress as () => Promise<void>
    )();
  });
  expect(f.mutation).toHaveBeenCalledTimes(2);
});

it.each([{ owner: false }, { loading: true }])(
  'hides policy controls without authoritative owner access (%j)',
  async options => {
    const f = await fixture(options);
    expect(f.control('All members can create Group Events')).toBeUndefined();
    expect(f.control('Managers only can create Group Events')).toBeUndefined();
  }
);
