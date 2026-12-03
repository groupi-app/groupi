import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

async function fixture(registerBeforeIssue: boolean) {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'guest-exclusion-owner');
  const username = 'guest-exclusion-recipient';
  const existing = registerBeforeIssue
    ? await createAuthAccount(t, username)
    : null;
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Community',
  });
  const { eventId } = await t.mutation(internal.groupEvents.creation.create, {
    personId: owner.personId,
    userId: owner.user._id,
    groupId,
    event: { title: 'Group plans' },
  });
  await t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
    eventId,
    personId: owner.personId,
    enabled: true,
  });
  const issue = (operationId: string) =>
    t.mutation(internal.invites.groupGuestInvitations.issue, {
      eventId,
      personId: owner.personId,
      email: `${username}@example.com`,
      operationId,
    });
  const issued = await issue('original');
  const recipient = existing ?? (await createAuthAccount(t, username));
  const bind = (token = issued.token) =>
    t.mutation(internal.invites.groupGuestRecipients.bindForPerson, {
      personId: recipient.personId,
      token,
    });
  const expelAndReinstate = async () => {
    const excluded = await owner.auth.mutation(api.groups.expulsions.expel, {
      groupId,
      personId: recipient.personId,
      operationId: crypto.randomUUID(),
    });
    await owner.auth.mutation(api.groups.expulsions.resume, {
      groupId,
      personId: recipient.personId,
      generation: excluded.generation,
      operationId: crypto.randomUUID(),
    });
    return owner.auth.mutation(api.groups.expulsions.reinstate, {
      groupId,
      personId: recipient.personId,
      generation: excluded.generation,
      operationId: crypto.randomUUID(),
    });
  };
  return {
    t,
    owner,
    recipient,
    groupId,
    eventId,
    issue,
    issued,
    bind,
    expelAndReinstate,
  };
}

describe('Group guest invitations across coordinated exclusion', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it.each([true, false])(
    'keeps an earlier invitation retired after reinstatement (registered before issuance=%s)',
    async registered => {
      const f = await fixture(registered);
      expect(await f.issue('original')).toEqual(f.issued);
      const result = await f.expelAndReinstate();
      expect(result).toMatchObject({ exclusion: 'inactive', generation: 1 });
      expect(await f.bind()).toEqual({ bound: false });
      await expect(f.issue('original')).rejects.toThrow('INVITE_UNAVAILABLE');
      const fresh = await f.issue('after-reinstatement');
      expect(await f.bind(fresh.token)).toEqual({ bound: true });
    }
  );

  it('fences repeated exclusion generations even when they share the same clock time', async () => {
    const f = await fixture(true);
    await f.expelAndReinstate();
    const between = await f.issue('between-exclusions');
    expect(await f.bind(between.token)).toEqual({ bound: true });
    expect(await f.expelAndReinstate()).toMatchObject({ generation: 2 });
    expect(await f.bind(between.token)).toEqual({ bound: false });
    await expect(f.issue('between-exclusions')).rejects.toThrow(
      'INVITE_UNAVAILABLE'
    );
    const fresh = await f.issue('after-second-exclusion');
    expect(await f.bind(fresh.token)).toEqual({ bound: true });
  });

  it('keeps a bound recipient generation authoritative after their email changes', async () => {
    const f = await fixture(true);
    await f.t.mutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: 'user',
        where: [{ field: '_id', operator: 'eq', value: f.recipient.user._id }],
        update: { email: 'new-address@example.com' },
      },
    });
    expect(await f.issue('original')).toEqual(f.issued);
    await f.expelAndReinstate();
    expect(await f.bind()).toEqual({ bound: false });
    await expect(f.issue('original')).rejects.toThrow('INVITE_UNAVAILABLE');
  });

  it('rejects replay while the recipient is currently excluded', async () => {
    const f = await fixture(true);
    await f.owner.auth.mutation(api.groups.expulsions.expel, {
      groupId: f.groupId,
      personId: f.recipient.personId,
      operationId: crypto.randomUUID(),
    });
    expect(await f.bind()).toEqual({ bound: false });
    await expect(f.issue('original')).rejects.toThrow('FORBIDDEN');
  });
});
