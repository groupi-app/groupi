import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

async function fixture(expiresAt?: number) {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'guest-transport-owner');
  const outsider = await createAuthAccount(t, 'guest-transport-outsider');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Private community',
  });
  const start = Date.now() + 60_000;
  const end = Date.now() + 120_000;
  const { eventId } = await owner.auth.mutation(
    api.events.mutations.createEvent,
    {
      category: 'GROUP',
      groupId,
      title: 'Private Group dinner',
      description: 'Private dinner description',
      location: 'Private address',
      chosenDateTime: new Date(start).toISOString(),
      chosenEndDateTime: new Date(end).toISOString(),
      timezone: 'UTC',
    }
  );
  await t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
    eventId,
    personId: owner.personId,
    enabled: true,
  });
  const email = 'guest-transport-recipient@example.com';
  const invitation = await t.mutation(
    internal.invites.groupGuestInvitations.issue,
    {
      eventId,
      personId: owner.personId,
      email,
      operationId: 'first',
      expiresAt,
    }
  );
  const recipient = await createAuthAccount(t, 'guest-transport-recipient');
  const input = { token: invitation.token };
  const preview = () =>
    recipient.auth.mutation(
      api.groupEvents.guestMutations.verifyPreview,
      input
    );
  const accept = () =>
    recipient.auth.mutation(api.groupEvents.guestMutations.accept, input);
  const header = () =>
    owner.auth.query(api.events.queries.getEventHeader, { eventId });
  return {
    t,
    owner,
    outsider,
    recipient,
    groupId,
    eventId,
    start,
    end,
    invitation,
    input,
    preview,
    accept,
    header,
  };
}

describe('Native Group guest invitation transport draft', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('keeps signed-out, wrong-account and invalid previews neutral and limits a verified preview to essential logistics', async () => {
    const f = await fixture();
    expect(
      await f.t.mutation(api.groupEvents.guestMutations.verifyPreview, f.input)
    ).toEqual({ state: 'UNAVAILABLE' });
    expect(
      await f.outsider.auth.mutation(
        api.groupEvents.guestMutations.verifyPreview,
        f.input
      )
    ).toEqual({ state: 'UNAVAILABLE' });
    expect(
      await f.recipient.auth.mutation(
        api.groupEvents.guestMutations.verifyPreview,
        { token: 'unknown' }
      )
    ).toEqual({ state: 'UNAVAILABLE' });
    expect(await f.preview()).toEqual({
      state: 'READY',
      event: {
        eventId: f.eventId,
        title: 'Private Group dinner',
        description: 'Private dinner description',
        location: 'Private address',
        chosenDateTime: f.start,
        chosenEndDateTime: f.end,
        timezone: 'UTC',
      },
    });
    expect((await f.header()).event.memberCount).toBe(1);
    await expect(
      f.recipient.auth.query(api.events.queries.getEventHeader, {
        eventId: f.eventId,
      })
    ).rejects.toThrow();
  });

  it('binds the first verified preview to that account before disclosing logistics', async () => {
    const f = await fixture();
    expect(await f.preview()).toMatchObject({ state: 'READY' });
    await f.t.mutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: 'user',
        where: [{ field: '_id', operator: 'eq', value: f.recipient.user._id }],
        update: { email: 'moved-recipient@example.com' },
      },
    });
    await f.t.mutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: 'user',
        where: [{ field: '_id', operator: 'eq', value: f.outsider.user._id }],
        update: { email: 'guest-transport-recipient@example.com' },
      },
    });
    expect(
      await f.outsider.auth.mutation(
        api.groupEvents.guestMutations.verifyPreview,
        f.input
      )
    ).toEqual({ state: 'UNAVAILABLE' });
    expect(await f.preview()).toMatchObject({ state: 'READY' });
    expect((await f.header()).event.memberCount).toBe(1);
  });

  it('authenticates explicit acceptance and preserves the accepted RSVP after token expiry', async () => {
    const f = await fixture(Date.now() + 1000);
    await expect(
      f.t.mutation(api.groupEvents.guestMutations.accept, f.input)
    ).rejects.toThrow('Authentication');
    await expect(
      f.outsider.auth.mutation(api.groupEvents.guestMutations.accept, f.input)
    ).rejects.toThrow('FORBIDDEN');
    expect((await f.header()).event.memberCount).toBe(1);
    const [first, repeated] = await Promise.all([f.accept(), f.accept()]);
    expect(repeated).toEqual(first);
    expect(first).toMatchObject({ role: 'ATTENDEE', rsvpStatus: 'PENDING' });
    await f.recipient.auth.mutation(api.events.mutations.updateRSVP, {
      eventId: f.eventId,
      rsvpStatus: 'YES',
    });
    vi.setSystemTime(Date.now() + 2000);
    expect(await f.accept()).toMatchObject({
      membershipId: first.membershipId,
      rsvpStatus: 'YES',
    });
    const joined = await f.preview();
    expect(joined).toMatchObject({ state: 'JOINED', rsvpStatus: 'YES' });
    expect(Object.keys(joined).sort()).toEqual([
      'event',
      'rsvpStatus',
      'state',
    ]);
    expect((await f.header()).event.memberCount).toBe(2);
  });

  it.each(['expiry', 'revocation'] as const)(
    'keeps a pending preview neutral after %s',
    async condition => {
      const f = await fixture(Date.now() + 1000);
      if (condition === 'expiry') vi.setSystemTime(Date.now() + 1000);
      else
        await f.t.mutation(internal.invites.groupGuestInvitations.revoke, {
          eventId: f.eventId,
          personId: f.owner.personId,
          inviteId: f.invitation.inviteId,
        });
      expect(await f.preview()).toEqual({ state: 'UNAVAILABLE' });
      await expect(f.accept()).rejects.toThrow('FORBIDDEN');
      expect((await f.header()).event.memberCount).toBe(1);
    }
  );

  it('keeps unverified accounts neutral and returns no accepted preview after guests are disabled', async () => {
    const f = await fixture();
    const identity = {
      model: 'user' as const,
      where: [
        {
          field: '_id' as const,
          operator: 'eq' as const,
          value: f.recipient.user._id,
        },
      ],
    };
    await f.t.mutation(components.betterAuth.adapter.updateOne, {
      input: { ...identity, update: { emailVerified: false } },
    });
    expect(await f.preview()).toEqual({ state: 'UNAVAILABLE' });
    await f.t.mutation(components.betterAuth.adapter.updateOne, {
      input: { ...identity, update: { emailVerified: true } },
    });
    await f.accept();
    await f.t.mutation(internal.invites.groupGuestInvitations.setPolicy, {
      eventId: f.eventId,
      personId: f.owner.personId,
      enabled: false,
      confirmGuestRemoval: true,
    });
    expect(await f.preview()).toEqual({ state: 'UNAVAILABLE' });
    await expect(f.accept()).rejects.toThrow('INVITE_UNAVAILABLE');
  });
});
