import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

async function fixture() {
  const t = createTestInstance();
  registerBetterAuth(t);
  const manager = await createAuthAccount(t, 'guest-manager');
  const intended = await createAuthAccount(t, 'guest-recipient');
  const outsider = await createAuthAccount(t, 'guest-outsider');
  const groupId = await manager.auth.mutation(
    api.groups.mutations.createGroup,
    { name: 'Community' }
  );
  const { eventId } = await manager.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Private dinner' }
  );
  const token = 'recipient-invitation';
  const invitationId = await t.run(async ctx => {
    await ctx.db.patch(eventId, {
      category: 'GROUP',
      groupId,
      allowExternalGuests: true,
      guestPolicyEpoch: 1,
    });
    return ctx.db.insert('groupEventGuestInvites', {
      eventId,
      token,
      recipientEmail: intended.user.email,
      policyEpoch: 1,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  });
  const bind = (personId: typeof intended.personId) =>
    t.mutation(internal.invites.groupGuestRecipients.bindForPerson, {
      personId,
      token,
    });
  return { t, intended, outsider, groupId, eventId, invitationId, bind };
}

describe('Internal Group guest recipient binding', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('binds only the verified intended account and keeps that binding after its email changes', async () => {
    const { t, intended, outsider, bind } = await fixture();
    expect(await bind(outsider.personId)).toEqual({ bound: false });
    expect(await bind(intended.personId)).toEqual({ bound: true });
    await t.mutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: 'user',
        where: [{ field: '_id', operator: 'eq', value: intended.user._id }],
        update: { email: 'changed@example.com' },
      },
    });
    expect(await bind(intended.personId)).toEqual({ bound: true });
    expect(await bind(outsider.personId)).toEqual({ bound: false });
  });

  it('keeps unverified recipients unbound and can bind after verification', async () => {
    const { t, intended, bind } = await fixture();
    const identity = {
      model: 'user' as const,
      where: [
        {
          field: '_id' as const,
          operator: 'eq' as const,
          value: intended.user._id,
        },
      ],
    };
    await t.mutation(components.betterAuth.adapter.updateOne, {
      input: { ...identity, update: { emailVerified: false } },
    });
    expect(await bind(intended.personId)).toEqual({ bound: false });
    await t.mutation(components.betterAuth.adapter.updateOne, {
      input: { ...identity, update: { emailVerified: true } },
    });
    expect(await bind(intended.personId)).toEqual({ bound: true });
  });

  it('checks revocation, expiry and the active guest policy before returning a binding', async () => {
    const { t, intended, eventId, invitationId, bind } = await fixture();
    expect(await bind(intended.personId)).toEqual({ bound: true });
    await t.run(ctx => ctx.db.patch(eventId, { allowExternalGuests: false }));
    expect(await bind(intended.personId)).toEqual({ bound: false });
    await t.run(ctx =>
      ctx.db.patch(eventId, { allowExternalGuests: true, guestPolicyEpoch: 2 })
    );
    expect(await bind(intended.personId)).toEqual({ bound: false });
    await t.run(ctx =>
      ctx.db.patch(invitationId, { policyEpoch: 2, revokedAt: Date.now() })
    );
    expect(await bind(intended.personId)).toEqual({ bound: false });
    await t.run(ctx =>
      ctx.db.patch(invitationId, {
        revokedAt: undefined,
        expiresAt: Date.now(),
      })
    );
    expect(await bind(intended.personId)).toEqual({ bound: false });
  });

  it('does not bind a globally banned account', async () => {
    const { t, intended, bind } = await fixture();
    await t.mutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: 'user',
        where: [{ field: '_id', operator: 'eq', value: intended.user._id }],
        update: { banned: true },
      },
    });
    expect(await bind(intended.personId)).toEqual({ bound: false });
  });

  it('does not bind when the owning Group no longer exists', async () => {
    const { t, intended, groupId, bind } = await fixture();
    await t.run(ctx => ctx.db.delete(groupId));
    expect(await bind(intended.personId)).toEqual({ bound: false });
  });
});
