import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

async function fixture() {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'guest-reopening-owner');
  const guest = await createAuthAccount(t, 'guest-reopening-recipient');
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
      email: guest.user.email,
      operationId,
    });
  const issued = await issue('original');
  const bind = (token = issued.token) =>
    t.mutation(internal.invites.groupGuestRecipients.bindForPerson, {
      personId: guest.personId,
      token,
    });
  const lifecycle = async (action: 'complete' | 'reopen' | 'reschedule') => {
    const state = await owner.auth.query(
      api.events.lifecycleOperations.getLifecycle,
      { eventId }
    );
    return owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
      eventId,
      action,
      operationId: crypto.randomUUID(),
      expectedRevision: state.revision,
      ...(action === 'reschedule'
        ? { startsAt: Date.now() + 60_000, endsAt: Date.now() + 120_000 }
        : {}),
    });
  };
  const header = () =>
    owner.auth.query(api.events.queries.getEventHeader, { eventId });
  return { t, owner, guest, eventId, issued, issue, bind, lifecycle, header };
}

describe('Pending Group guest invitations across Event reopening', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('retires prior pending invitations after explicit completion and reopening', async () => {
    const f = await fixture();
    await f.lifecycle('complete');
    await f.lifecycle('reopen');
    expect(await f.bind()).toEqual({ bound: false });
    await expect(f.issue('original')).rejects.toThrow('INVITE_UNAVAILABLE');
    const fresh = await f.issue('fresh');
    expect(await f.bind(fresh.token)).toEqual({ bound: true });
    expect((await f.header()).event).toMatchObject({
      guestInvitationEpoch: 1,
      guestPolicyEpoch: 1,
    });
  });

  it.each(['choose', 'reset', 'lifecycle'] as const)(
    'retires a scheduled completion once through %s',
    async route => {
      const f = await fixture();
      const start = Date.now() + 1000;
      const end = start + 1000;
      await f.owner.auth.mutation(api.events.mutations.chooseEventDate, {
        eventId: f.eventId,
        chosenDateTime: start,
        chosenEndDateTime: end,
        selectionSource: 'MANUAL',
      });
      vi.setSystemTime(end);
      if (route === 'choose')
        await f.owner.auth.mutation(api.events.mutations.chooseEventDate, {
          eventId: f.eventId,
          chosenDateTime: Date.now() + 60_000,
          chosenEndDateTime: Date.now() + 120_000,
          selectionSource: 'MANUAL',
        });
      if (route === 'reset')
        await f.owner.auth.mutation(api.events.mutations.resetEventDate, {
          eventId: f.eventId,
        });
      if (route === 'lifecycle') await f.lifecycle('reschedule');
      expect(await f.bind()).toEqual({ bound: false });
      expect((await f.header()).event).toMatchObject({
        guestInvitationEpoch: 1,
        guestPolicyEpoch: 1,
      });
    }
  );

  it.each([
    { mode: 'SINGLE', completion: 'explicit' },
    { mode: 'POLL', completion: 'explicit' },
    { mode: 'SINGLE', completion: 'scheduled' },
    { mode: 'POLL', completion: 'scheduled' },
  ] as const)(
    'retires a $completion completion once through $mode settings',
    async ({ mode, completion }) => {
      const f = await fixture();
      const start = Date.now() + 60_000;
      const end = Date.now() + 120_000;
      await f.owner.auth.mutation(api.events.mutations.chooseEventDate, {
        eventId: f.eventId,
        chosenDateTime: start,
        chosenEndDateTime: end,
        selectionSource: 'MANUAL',
      });
      if (completion === 'explicit') await f.lifecycle('complete');
      else vi.setSystemTime(end);
      const settings = await f.owner.auth.query(
        api.events.queries.getSettings,
        {
          eventId: f.eventId,
        }
      );
      await f.owner.auth.mutation(api.events.mutations.saveSettings, {
        eventId: f.eventId,
        expectedRevision: settings.revision,
        patch: {
          date:
            mode === 'SINGLE'
              ? {
                  mode,
                  start:
                    completion === 'explicit' ? start : Date.now() + 60_000,
                  end: completion === 'explicit' ? end : Date.now() + 120_000,
                  confirmedReset: true,
                }
              : {
                  mode,
                  options: [{ start: Date.now() + 180_000 }],
                  confirmedReset: true,
                },
        },
      });
      expect(await f.bind()).toEqual({ bound: false });
      expect((await f.header()).event).toMatchObject({
        guestInvitationEpoch: 1,
        guestPolicyEpoch: 1,
      });
    }
  );

  it('keeps pending invitations when a live Event is rescheduled before completion', async () => {
    const f = await fixture();
    await f.owner.auth.mutation(api.events.mutations.chooseEventDate, {
      eventId: f.eventId,
      chosenDateTime: Date.now() + 30_000,
      chosenEndDateTime: Date.now() + 60_000,
      selectionSource: 'MANUAL',
    });
    await f.lifecycle('reschedule');
    expect(await f.bind()).toEqual({ bound: true });
    expect(await f.issue('original')).toEqual(f.issued);
    expect((await f.header()).event.guestInvitationEpoch ?? 0).toBe(0);
  });

  it('retires each completed lifetime even when repeated completion uses the same clock time', async () => {
    const f = await fixture();
    await f.lifecycle('complete');
    await f.lifecycle('reopen');
    const between = await f.issue('between-lifetimes');
    expect(await f.bind(between.token)).toEqual({ bound: true });
    await f.lifecycle('complete');
    await f.lifecycle('reopen');
    expect(await f.bind(between.token)).toEqual({ bound: false });
    expect((await f.header()).event).toMatchObject({
      guestInvitationEpoch: 2,
      guestPolicyEpoch: 1,
    });
  });

  it('keeps the invitation epoch when a guarded admission edit leaves the Event complete', async () => {
    const f = await fixture();
    const end = Date.now() + 2000;
    await f.owner.auth.mutation(api.events.mutations.chooseEventDate, {
      eventId: f.eventId,
      chosenDateTime: end - 1000,
      chosenEndDateTime: end,
      selectionSource: 'MANUAL',
    });
    vi.setSystemTime(end);
    await f.owner.auth.mutation(api.events.mutations.updateAdmissionPolicy, {
      eventId: f.eventId,
      admissionPolicy: 'DIRECT',
    });
    expect((await f.header()).event.guestInvitationEpoch ?? 0).toBe(0);
    await f.lifecycle('reschedule');
    expect((await f.header()).event.guestInvitationEpoch).toBe(1);
    expect(await f.bind()).toEqual({ bound: false });
  });
});
