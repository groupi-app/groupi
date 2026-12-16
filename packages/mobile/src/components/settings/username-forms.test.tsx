import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConvexError } from 'convex/values';
import { useMutation, useQuery } from 'convex/react';
import OnboardingScreen from '../../../app/onboarding';
import { UsernameSection } from './username-section';

vi.unmock('@groupi/shared/hooks');
vi.mock('uniwind', () => ({
  withUniwind: (component: unknown) => component,
  useCSSVariable: () => 'currentColor',
}));
vi.unmock('convex/_generated/api');
vi.mock('../../context/global-user-context', () => ({
  useGlobalUser: () => ({
    isLoading: false,
    isAuthenticated: true,
    needsOnboarding: true,
  }),
}));

const require = createRequire(import.meta.url);
interface Host {
  props: Record<string, unknown>;
  children: (Host | string)[];
}
interface Mounted {
  root: { findAllByType: (type: string) => Host[] };
  update: (element: ReactNode) => void;
  unmount: () => void;
}
const renderer = require(
  require.resolve('react-test-renderer', {
    paths: [
      dirname(require.resolve('@testing-library/react-native/package.json')),
    ],
  })
) as { create: (element: ReactNode) => Mounted };

const availability = new Map<string, { available: boolean }>();
const save = vi.fn();
let mounted: Mounted;
beforeEach(() => {
  vi.useFakeTimers();
  availability.clear();
  save
    .mockReset()
    .mockRejectedValue(new ConvexError({ code: 'USERNAME_TAKEN' }));
  vi.mocked(useMutation).mockReturnValue(save as never);
  vi.mocked(useQuery).mockImplementation((...queryArgs) => {
    const args: unknown = queryArgs[1];
    if (args && typeof args === 'object' && 'username' in args) {
      return availability.get(String(args.username));
    }
    return undefined;
  });
});
afterEach(async () => {
  if (mounted) await act(async () => mounted.unmount());
  vi.useRealTimers();
});

function text(host: Host): string {
  return host.children
    .map(child => (typeof child === 'string' ? child : text(child)))
    .join('');
}

function usernameInput() {
  return mounted.root
    .findAllByType('TextInput')
    .find(host =>
      ['Username', 'Username *'].includes(String(host.props.accessibilityLabel))
    )!;
}

async function enter(value: string) {
  await act(async () => {
    (usernameInput().props.onChangeText as (value: string) => void)(value);
  });
}

function button(label: string) {
  return mounted.root
    .findAllByType('Pressable')
    .find(host => text(host) === label);
}

function expectMessage(message: RegExp) {
  expect(
    mounted.root.findAllByType('Text').some(host => message.test(text(host)))
  ).toBe(true);
}

it.each([
  ['Complete Setup', () => <OnboardingScreen />],
  ['Save Username', () => <UsernameSection currentUsername='reader' />],
] as const)(
  '%s waits for the current draft and preserves it after a concurrent claim',
  async (label, view) => {
    await act(async () => {
      mounted = renderer.create(view());
    });
    if (label === 'Save Username') {
      await enter(' READER ');
      expect(button(label)).toBeUndefined();
    }

    await enter('ab');
    expectMessage(/between 3 and 50/);
    expect(button(label)?.props.disabled).toBe(true);
    await enter('a'.repeat(51));
    expectMessage(/between 3 and 50/);
    await enter('has.period');
    expectMessage(/can only contain/);
    await enter('first-name');
    await act(async () => vi.advanceTimersByTimeAsync(500));
    await enter('  LAST_Name  ');
    expect(button(label)?.props.disabled).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(500));
    availability.set('last_name', { available: true });
    await act(async () => mounted.update(view()));
    expect(button(label)?.props.disabled).toBe(false);
    availability.set('first-name', { available: false });
    await act(async () => mounted.update(view()));
    expect(button(label)?.props.disabled).toBe(false);

    await act(async () => {
      await (button(label)?.props.onPress as () => Promise<void>)();
    });
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'last_name' })
    );
    expect(usernameInput().props.value).toBe('  LAST_Name  ');
    expectMessage(/Username is already taken\. Choose another\./);
    expect(button(label)?.props.disabled).toBe(true);

    availability.set('last_name', { available: false });
    await act(async () => mounted.update(view()));
    expect(button(label)?.props.disabled).toBe(true);
    availability.set('last_name', { available: true });
    await act(async () => mounted.update(view()));
    expectMessage(/Username is available/);
    expect(button(label)?.props.disabled).toBe(false);
  }
);
