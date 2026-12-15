import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

async function fixture() {
  const t = createTestInstance();
  registerBetterAuth(t);
  const manager = await createAuthAccount(t, 'guest-delivery-manager');
  const outsider = await createAuthAccount(t, 'guest-delivery-outsider');
  const groupId = await manager.auth.mutation(
    api.groups.mutations.createGroup,
    {
      name: 'Private group',
    }
  );
  const { eventId } = await manager.auth.mutation(
    api.events.mutations.createEvent,
    {
      title: 'Private dinner',
    }
  );
  await t.run(ctx => ctx.db.patch(eventId, { category: 'GROUP', groupId }));
  const management = api.invites.groupGuestManagement;
  await manager.auth.mutation(management.setPolicy, { eventId, enabled: true });
  const input = {
    eventId,
    email: 'unregistered-recipient@example.com',
    operationId: 'guest-delivery',
  };
  return { t, manager, outsider, management, input, eventId };
}

describe('Group Event guest management delivery', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('authorizes management, queues once, and lists invitations without their token', async () => {
    const { t, manager, outsider, management, input, eventId } =
      await fixture();
    const list = { eventId, paginationOpts: { numItems: 20, cursor: null } };
    await expect(outsider.auth.query(management.list, list)).rejects.toThrow(
      'FORBIDDEN'
    );
    await expect(
      outsider.auth.mutation(management.send, input)
    ).rejects.toThrow('FORBIDDEN');
    const [first, second] = await Promise.all([
      manager.auth.mutation(management.send, input),
      manager.auth.mutation(management.send, input),
    ]);
    expect(second).toBe(first);
    expect(await manager.auth.query(management.list, list)).toMatchObject({
      enabled: true,
      canInvite: true,
      page: [
        {
          inviteId: first,
          email: input.email,
          status: 'PENDING',
          delivery: 'QUEUED',
        },
      ],
    });
    const result = await manager.auth.query(management.list, list);
    expect(result.page[0]).not.toHaveProperty('token');
    const jobs = await t.run(ctx =>
      ctx.db.system.query('_scheduled_functions').collect()
    );
    expect(
      jobs.filter(job => job.name.includes('sendGroupGuestInvite'))
    ).toHaveLength(1);
  });

  it('suppresses queued mail when policy or the exact invitation is revoked', async () => {
    const { t, manager, management, input, eventId } = await fixture();
    const revoked = await manager.auth.mutation(management.send, input);
    await manager.auth.mutation(management.revoke, {
      eventId,
      inviteId: revoked,
    });
    const disabled = await manager.auth.mutation(management.send, {
      ...input,
      operationId: 'before-disable',
    });
    await expect(
      manager.auth.mutation(management.setPolicy, {
        eventId,
        enabled: false,
      })
    ).rejects.toThrow('CONFIRMATION_REQUIRED');
    await manager.auth.mutation(management.setPolicy, {
      eventId,
      enabled: false,
      confirmGuestRemoval: true,
    });
    await manager.auth.mutation(management.setPolicy, {
      eventId,
      enabled: true,
    });
    await expect(manager.auth.mutation(management.send, input)).rejects.toThrow(
      'no longer available'
    );
    for (const inviteId of [revoked, disabled]) {
      expect(
        await t.mutation(internal.invites.groupGuestManagement.claimDelivery, {
          inviteId,
        })
      ).toBeNull();
      expect(await t.run(ctx => ctx.db.get(inviteId))).toMatchObject({
        delivery: { state: 'SUPPRESSED' },
      });
    }
  });

  it('sends neutral mail with the same provider idempotency key on retry', async () => {
    const { t, manager, management, input, eventId } = await fixture();
    vi.stubEnv('RESEND_API_KEY', 'synthetic-only');
    vi.stubEnv('SITE_URL', 'https://preview.example.com');
    const provider = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', provider);
    const inviteId = await manager.auth.mutation(management.send, input);
    const send = () =>
      t.action(internal.invites.actions.sendGroupGuestInvite, { inviteId });
    await send();
    expect(await t.run(ctx => ctx.db.get(inviteId))).toMatchObject({
      delivery: { state: 'FAILED' },
    });
    await manager.auth.mutation(management.retry, { eventId, inviteId });
    await send();
    const [first, second] = provider.mock.calls;
    expect(first).toEqual(second);
    expect(first[0]).toBe('https://api.resend.com/emails');
    expect(first[1]?.headers).toMatchObject({
      'Idempotency-Key': 'group-event-guest/' + inviteId,
    });
    const body = first[1]?.body;
    expect(body).toEqual(
      expect.stringContaining('https://preview.example.com/invite/')
    );
    expect(body).toEqual(expect.stringContaining('kind=group-guest'));
    expect(body).not.toEqual(expect.stringContaining('Private dinner'));
    expect(body).not.toEqual(expect.stringContaining('Private group'));
    expect(await t.run(ctx => ctx.db.get(inviteId))).toMatchObject({
      delivery: { state: 'SENT', attempt: 2 },
    });
  });

  it('retries with the exact invite and ignores a stale delivery completion', async () => {
    const { t, manager, management, input, eventId } = await fixture();
    const inviteId = await manager.auth.mutation(management.send, input);
    const claim = () =>
      t.mutation(internal.invites.groupGuestManagement.claimDelivery, {
        inviteId,
      });
    const finish = (attempt: number, delivered: boolean) =>
      t.mutation(internal.invites.groupGuestManagement.finishDelivery, {
        inviteId,
        attempt,
        delivered,
      });
    const first = await claim();
    expect(first).toMatchObject({ email: input.email, attempt: 1 });
    expect(await claim()).toBeNull();
    await finish(1, false);
    await manager.auth.mutation(management.retry, { eventId, inviteId });
    expect(await claim()).toEqual({ ...first, attempt: 2 });
    await finish(1, true);
    expect(await t.run(ctx => ctx.db.get(inviteId))).toMatchObject({
      delivery: { state: 'SENDING', attempt: 2 },
    });
    await finish(2, true);
    expect(await t.run(ctx => ctx.db.get(inviteId))).toMatchObject({
      delivery: { state: 'SENT', attempt: 2 },
    });
  });
});
