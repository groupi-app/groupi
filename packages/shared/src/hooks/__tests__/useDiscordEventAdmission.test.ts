import { createRequire } from 'node:module';
import { createElement, useLayoutEffect } from 'react';
import { getFunctionName } from 'convex/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Id } from '../../../../../convex/_generated/dataModel';
import { useDiscordEventAdmission } from '../../index';
import { createDiscordEventAdmissionHooks } from '..';
import { api } from '../../../../../convex/_generated/api';

const nativeRequire = createRequire(
  new URL('../../../../mobile/package.json', import.meta.url)
);
const renderer = nativeRequire(
  nativeRequire.resolve('react-test-renderer', {
    paths: [nativeRequire.resolve('@testing-library/react-native')],
  })
);
const { act } = renderer;
const actions = { preview: vi.fn(), join: vi.fn(), apply: vi.fn() };
let account: string | null;
vi.mock('convex/react', async importOriginal => ({
  ...(await importOriginal<typeof import('convex/react')>()),
  useQuery: () => account && { user: { _id: account } },
  useAction: (ref: Parameters<typeof getFunctionName>[0]) =>
    actions[getFunctionName(ref).split(':')[1] as keyof typeof actions],
}));

const eventId = 'first' as Id<'events'>;
let current: ReturnType<typeof useDiscordEventAdmission>;
let tree:
  | { update: (node: React.ReactElement) => void; unmount: () => void }
  | undefined;
function Probe({ id }: { id: Id<'events'> }) {
  const value = useDiscordEventAdmission(id);
  useLayoutEffect(() => {
    current = value;
  });
  return null;
}
async function render(id = eventId) {
  await act(async () => {
    const node = createElement(Probe, { id });
    if (tree) tree.update(node);
    else tree = renderer.create(node);
  });
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  account = 'visitor';
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it('checks access on opening the Event without enrolling the visitor', async () => {
  const check = Promise.withResolvers<unknown>();
  actions.preview.mockReturnValueOnce(check.promise);
  await render();
  expect(current).toMatchObject({ preview: null, loading: true, error: null });
  await act(async () =>
    check.resolve({ status: 'unlinked', guildName: 'Club' })
  );
  expect(current).toMatchObject({
    preview: { status: 'unlinked', guildName: 'Club' },
    loading: false,
  });
  expect(actions.preview).toHaveBeenCalledWith({ eventId });
  expect(actions.join).not.toHaveBeenCalled();
  expect(actions.apply).not.toHaveBeenCalled();
});
const eligible = {
  status: 'eligible',
  admissionMode: 'direct',
  event: { title: 'Private' },
};
it('drops private data on account and Event changes, even across late replies', async () => {
  const stale = Promise.withResolvers<unknown>();
  actions.preview
    .mockResolvedValueOnce(eligible)
    .mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce({ status: 'ineligible' });
  await render();
  expect(current.preview).toEqual(eligible);
  account = 'other';
  await render();
  expect(current.preview).toBeNull();
  await render('second' as Id<'events'>);
  await act(async () => stale.resolve(eligible));
  expect(current.preview).toEqual({ status: 'ineligible' });
  account = null;
  await render();
  expect(current.preview).toBeNull();
  expect(actions.preview).toHaveBeenCalledTimes(3);
});
it('clears stale previews and allows retry after a failed check without exposing server errors', async () => {
  const stale = Promise.withResolvers<unknown>();
  actions.preview
    .mockResolvedValueOnce(eligible)
    .mockReturnValueOnce(stale.promise)
    .mockRejectedValueOnce(new Error('private details'))
    .mockResolvedValueOnce({ status: 'unavailable' });
  await render();
  await act(async () => {
    void current.refresh();
  });
  expect(current.preview).toBeNull();
  await act(async () => current.refresh());
  await act(async () => stale.resolve(eligible));
  expect(current).toMatchObject({
    loading: false,
    preview: null,
    error: expect.stringMatching(/try again/i),
  });
  expect(current.error).not.toContain('private details');
  await act(async () => current.refresh());
  expect(current).toMatchObject({
    preview: { status: 'unavailable' },
    error: null,
  });
});
it('prevents duplicate joins and refreshes membership after success', async () => {
  actions.preview
    .mockResolvedValueOnce(eligible)
    .mockResolvedValueOnce({ status: 'member' });
  const pending = Promise.withResolvers<unknown>();
  actions.join.mockReturnValueOnce(pending.promise);
  await render();
  let joined!: Promise<unknown>;
  await act(async () => {
    joined = current.join();
    await expect(current.join()).rejects.toThrow();
  });
  expect(current.submitting).toBe(true);
  expect(actions.join).toHaveBeenCalledExactlyOnceWith({ eventId });
  await act(async () => {
    pending.resolve({ success: true });
    await joined;
  });
  expect(current).toMatchObject({
    submitting: false,
    preview: { status: 'member' },
  });
});
it('sends application answers and requires a fresh check after a rejected application', async () => {
  const approval = { ...eligible, admissionMode: 'approval' };
  actions.preview
    .mockResolvedValueOnce(approval)
    .mockResolvedValueOnce(approval)
    .mockResolvedValueOnce({ ...approval, status: 'pending' });
  actions.apply
    .mockRejectedValueOnce(new Error('private details'))
    .mockResolvedValueOnce({ success: true });
  const answers = { why: 'Interested' };
  await render();
  await act(async () => {
    await expect(current.apply(answers)).rejects.toThrow(/try again/i);
  });
  expect(current).toMatchObject({
    preview: null,
    submitting: false,
    error: expect.stringMatching(/try again/i),
  });
  expect(actions.apply).toHaveBeenCalledWith({ eventId, answers });
  await act(async () => current.refresh());
  await act(async () => current.apply(answers));
  expect(current).toMatchObject({
    preview: { status: 'pending' },
    error: null,
  });
});
it('rejects a stale completion so the new account cannot be treated as joined', async () => {
  const pending = Promise.withResolvers<unknown>();
  actions.preview
    .mockResolvedValueOnce(eligible)
    .mockResolvedValueOnce({ status: 'unlinked' });
  actions.join.mockReturnValueOnce(pending.promise);
  await render();
  let joined!: Promise<unknown>;
  await act(async () => {
    joined = current.join();
  });
  account = 'other';
  await render();
  expect(current.submitting).toBe(false);
  await act(async () => {
    pending.resolve({ success: true });
    await expect(joined).rejects.toThrow();
  });
  expect(current).toMatchObject({
    preview: { status: 'unlinked' },
    error: null,
  });
});

it('runs against the mobile Convex provider with generated references', async () => {
  const sdk = nativeRequire('convex/react');
  const hooks = createDiscordEventAdmissionHooks(api, sdk);
  const identity = { user: { _id: 'visitor' } };
  const client = {
    watchQuery: () => ({
      localQueryResult: () => identity,
      onUpdate: () => () => {},
      journal: () => undefined,
    }),
    action: async (ref: Parameters<typeof getFunctionName>[0]) => {
      expect(getFunctionName(ref)).toBe('discord/admission:preview');
      return { status: 'ineligible' };
    },
  };
  function MobileProbe() {
    const value = hooks.useDiscordEventAdmission(eventId);
    useLayoutEffect(() => {
      current = value;
    });
    return null;
  }
  await act(async () => {
    tree = renderer.create(
      createElement(sdk.ConvexProvider, { client }, createElement(MobileProbe))
    );
  });
  expect(current.preview).toEqual({ status: 'ineligible' });
});
