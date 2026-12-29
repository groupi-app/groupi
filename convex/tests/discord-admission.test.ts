import { afterEach, expect, it, vi } from 'vitest';
import { api, components } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance, createTestEventWithUser } from './test_helpers';

const admission = api.discord.admission;
const guild = { guildId: '123', guildName: 'Readers' };
const provider = vi.fn<typeof fetch>();
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  provider.mockReset();
});

async function fixture() {
  vi.useFakeTimers();
  vi.stubEnv('DISCORD_BOT_TOKEN', 'test');
  vi.stubGlobal('fetch', provider);
  const t = createTestInstance();
  registerBetterAuth(t);
  const { personId, eventId } = await createTestEventWithUser(t);
  const owner = await createAuthAccount(t, 'owner', personId);
  const guest = await createAuthAccount(t, 'guest');
  await t.run(ctx =>
    ctx.db.insert('discordGuildAuthorizations', {
      personId,
      ...guild,
      botInstalled: true,
      authorizedAt: Date.now(),
    })
  );
  const addon = { eventId, addonType: 'discord' };
  const enable = (
    config: typeof guild & {
      admissionEnabled?: boolean;
      roleIds?: string[];
      admissionMode?: 'approval' | 'direct';
      confirmExpansion?: boolean;
    }
  ) =>
    owner.auth.mutation(api.addons.mutations.enableAddon, { ...addon, config });
  const link = (accountId: string) =>
    t.mutation(components.betterAuth.adapter.create, {
      input: {
        model: 'account',
        data: {
          accountId,
          userId: guest.user._id,
          providerId: 'discord',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
    });
  return { t, owner, guest, eventId, enable, link, addon };
}

it('keeps legacy admission off and limits forwarded links to the server until one screened account qualifies', async () => {
  const { enable, guest, eventId, link } = await fixture();
  const preview = () => guest.auth.action(admission.preview, { eventId });
  await enable(guild);
  expect(await preview()).toEqual({ status: 'disabled' });
  await enable({
    ...guild,
    admissionEnabled: true,
    confirmExpansion: true,
    roleIds: ['7'],
  });
  expect(await preview()).toMatchObject({
    status: 'unlinked',
    guildName: 'Readers',
  });
  await link('1');
  provider.mockImplementation(async url =>
    Response.json(
      String(url).endsWith('/roles')
        ? [{ id: '7', name: 'Private' }]
        : { pending: String(url).endsWith('/1'), roles: ['7'] }
    )
  );
  expect(await preview()).toEqual({
    status: 'ineligible',
    guildName: 'Readers',
    guildIcon: null,
  });
  await link('2');
  const result = await preview();
  expect(result).toMatchObject({
    status: 'eligible',
    event: { title: 'Test Event', organizer: 'owner' },
  });
  expect(JSON.stringify(result)).not.toMatch(
    /Location|roles|Private|attendee|accountId/i
  );
});

it('checks membership again at join and keeps the source private after admission', async () => {
  const { enable, guest, owner, eventId, link } = await fixture();
  await enable({ ...guild, admissionEnabled: true });
  await link('1');
  provider
    .mockResolvedValueOnce(Response.json({ roles: [] }))
    .mockResolvedValueOnce(Response.json({ code: 10007 }, { status: 404 }));
  expect(await guest.auth.action(admission.preview, { eventId })).toMatchObject(
    { status: 'eligible' }
  );
  const join = () => guest.auth.action(admission.join, { eventId });
  await expect(join()).rejects.toThrow(/eligible/);
  provider.mockResolvedValueOnce(Response.json({ roles: [] }));
  const result = await join();
  expect(result).toMatchObject({ rsvpStatus: 'PENDING', role: 'ATTENDEE' });
  expect(
    (await owner.auth.query(admission.sources, { eventId })).memberships[
      result.membershipId
    ]
  ).toBe('Discord · Readers');
  await expect(
    guest.auth.query(admission.sources, { eventId })
  ).rejects.toThrow();
  expect(await guest.auth.action(admission.preview, { eventId })).toEqual({
    status: 'member',
  });
});

it('keeps one pending application through outages and rechecks the applicant at approval, including replay', async () => {
  const { enable, guest, owner, eventId, link } = await fixture();
  await enable({ ...guild, admissionEnabled: true, admissionMode: 'approval' });
  await link('1');
  provider.mockImplementation(async () => Response.json({ roles: [] }));
  const apply = () =>
    guest.auth.action(admission.apply, { eventId, answers: {} });
  await expect(guest.auth.action(admission.join, { eventId })).rejects.toThrow(
    /approval/
  );
  const { applicationId } = await apply();
  expect(await apply()).toEqual({ applicationId, status: 'PENDING' });
  expect(await guest.auth.action(admission.preview, { eventId })).toMatchObject(
    { status: 'pending' }
  );
  expect(
    (await owner.auth.query(admission.sources, { eventId })).applications[
      applicationId
    ]
  ).toBe('Discord · Readers');
  const approve = () => owner.auth.action(admission.approve, { applicationId });
  await expect(
    owner.auth.mutation(api.eventApplications.mutations.decide, {
      applicationId,
      decision: 'APPROVED',
    })
  ).rejects.toThrow();
  provider.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(approve()).rejects.toThrow(/try again/);
  provider.mockResolvedValueOnce(Response.json({ pending: true, roles: [] }));
  await expect(approve()).rejects.toThrow(/eligible/);
  expect(await approve()).toMatchObject({ status: 'APPROVED' });
  expect(await approve()).toMatchObject({ status: 'APPROVED' });
  expect(
    (await guest.auth.query(api.events.queries.getEventHeader, { eventId }))
      .userMembership
  ).toMatchObject({ role: 'ATTENDEE', rsvpStatus: 'PENDING' });
});

it('merges legacy edits, confirms broader access once, and drops obsolete roles on a server switch', async () => {
  const { t, owner, enable, addon, guest, link, eventId } = await fixture();
  await enable({
    ...guild,
    admissionEnabled: true,
    roleIds: ['7'],
    admissionMode: 'approval',
  });
  await enable(guild);
  const config = async () =>
    (await owner.auth.query(api.addons.queries.getAddonConfig, addon))?.config;
  expect(await config()).toMatchObject({
    roleIds: ['7'],
    admissionMode: 'approval',
  });
  await expect(enable({ ...guild, roleIds: [] })).rejects.toThrow(/Confirm/);
  await enable({ ...guild, roleIds: [], confirmExpansion: true });
  expect(await config()).not.toHaveProperty('confirmExpansion');
  await expect(enable({ ...guild, admissionMode: 'direct' })).rejects.toThrow(
    /Confirm/
  );
  const other = { guildId: '456', guildName: 'Other' };
  await t.run(ctx =>
    ctx.db.insert('discordGuildAuthorizations', {
      personId: owner.personId,
      ...other,
      botInstalled: true,
      authorizedAt: Date.now(),
    })
  );
  await enable({ ...guild, roleIds: ['7'] });
  await expect(enable(other)).rejects.toThrow(/Confirm/);
  await expect(enable({ ...other, confirmExpansion: true })).rejects.toThrow(
    /Confirm/
  );
  await expect(
    enable({ ...other, confirmExpansion: true, roleIds: ['7'] })
  ).rejects.toThrow(/role/);
  await enable({ ...other, confirmExpansion: true, roleIds: ['8'] });
  expect(await config()).toMatchObject({ ...other, roleIds: ['8'] });
  await link('1');
  let roles = ['7'];
  provider.mockImplementation(async url => {
    if (!String(url).includes('/guilds/456/'))
      return new Response(null, { status: 503 });
    return Response.json(
      String(url).endsWith('/roles')
        ? [{ id: '8', name: 'New role' }]
        : { roles }
    );
  });
  const apply = () =>
    guest.auth.action(admission.apply, { eventId, answers: {} });
  await expect(apply()).rejects.toThrow(/eligible/);
  roles = ['8'];
  expect(await apply()).toMatchObject({ status: 'PENDING' });
});

it('suspends on loss of all roles or the bot and reconnects without clearing restrictions', async () => {
  const { owner, guest, eventId, enable, link } = await fixture();
  await enable({ ...guild, admissionEnabled: true, roleIds: ['7', '8'] });
  await link('1');
  let roles = [{ id: '7', name: 'Reader' }];
  let removed = false;
  provider.mockImplementation(async url =>
    removed
      ? Response.json({ code: 50001 }, { status: 403 })
      : Response.json(String(url).endsWith('/roles') ? roles : { roles: ['7'] })
  );
  const preview = () => guest.auth.action(admission.preview, { eventId });
  const status = async () =>
    (await owner.auth.query(admission.sources, { eventId })).suspension;
  await expect(guest.auth.action(admission.listRoles, guild)).rejects.toThrow();
  expect(await owner.auth.action(admission.listRoles, guild)).toEqual(roles);
  expect(await preview()).toMatchObject({ status: 'eligible' });
  roles = [];
  expect(await preview()).toMatchObject({ status: 'unavailable' });
  expect(await status()).toBe('roles');
  roles = [{ id: '8', name: 'Reader' }];
  await owner.auth.action(admission.reconnect, { eventId });
  expect(await preview()).toMatchObject({ status: 'ineligible' });
  removed = true;
  expect(await preview()).toMatchObject({ status: 'unavailable' });
  expect(await status()).toBe('bot');
  const alerts = await owner.auth.query(
    api.notifications.queries.fetchNotificationsForPerson,
    {}
  );
  expect(alerts.notifications.map(n => n.discordSyncError)).toEqual(
    expect.arrayContaining([
      expect.stringContaining('Reinstall'),
      expect.stringContaining('role'),
    ])
  );
  removed = false;
  await owner.auth.action(admission.reconnect, { eventId });
  expect(await status()).toBeNull();
  expect(await preview()).toMatchObject({ status: 'ineligible' });
});

it.each([false, true])(
  'only closes applications with no other path when disabled (independent audience %s)',
  async independent => {
    const { t, owner, guest, eventId, enable, link, addon } = await fixture();
    await enable({
      ...guild,
      admissionEnabled: true,
      admissionMode: 'approval',
    });
    await link('1');
    provider.mockImplementation(async () => Response.json({ roles: [] }));
    const { applicationId } = await guest.auth.action(admission.apply, {
      eventId,
      answers: {},
    });
    if (independent)
      await t.run(ctx =>
        ctx.db.patch(eventId, {
          visibility: 'PUBLIC',
          admissionPolicy: 'APPLY',
        })
      );
    await owner.auth.mutation(api.addons.mutations.disableAddon, addon);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const { page } = await guest.auth.query(
      api.eventApplications.queries.history,
      { eventId, paginationOpts: { numItems: 5, cursor: null } }
    );
    if (independent) {
      expect(page[0].status).toBe('PENDING');
      expect(
        await owner.auth.action(admission.approve, { applicationId })
      ).toMatchObject({ status: 'APPROVED' });
    } else
      expect(page[0]).toMatchObject({
        status: 'DECLINED',
        decisions: [{ reason: expect.stringContaining('Discord') }],
      });
  }
);

it('withholds a stale preview and fences a join if admission is disabled during Discord verification', async () => {
  const { owner, guest, eventId, enable, link, addon } = await fixture();
  await link('1');
  const disable = async () => {
    await owner.auth.mutation(api.addons.mutations.disableAddon, addon);
    return Response.json({ roles: [] });
  };
  await enable({ ...guild, admissionEnabled: true });
  provider.mockImplementation(disable);
  expect(await guest.auth.action(admission.preview, { eventId })).toEqual({
    status: 'disabled',
  });
  await enable({ ...guild, admissionEnabled: true, confirmExpansion: true });
  await expect(guest.auth.action(admission.join, { eventId })).rejects.toThrow(
    /eligible/
  );
});

it('allows return after ordinary removal but enforces a ban and coordinated exclusion', async () => {
  const { t, owner, guest, eventId, enable, link } = await fixture();
  await enable({ ...guild, admissionEnabled: true });
  await link('1');
  provider.mockImplementation(async () => Response.json({ roles: [] }));
  const join = () => guest.auth.action(admission.join, { eventId });
  const first = await join();
  await owner.auth.mutation(api.events.mutations.removeMember, {
    membershipId: first.membershipId,
  });
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Other group',
  });
  const exclusion = await t.run(ctx =>
    ctx.db.insert('communityExclusions', {
      personId: guest.personId,
      groupId,
      active: true,
      generation: 1,
      operationId: 'block',
      eventIds: [eventId],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      cleanup: 'complete',
      conflicts: [],
    })
  );
  await expect(join()).rejects.toThrow(/eligible/);
  await t.run(ctx => ctx.db.patch(exclusion, { active: false }));
  const second = await join();
  expect(second.membershipId).not.toBe(first.membershipId);
  await owner.auth.mutation(api.events.mutations.banMember, {
    membershipId: second.membershipId,
  });
  await expect(join()).rejects.toThrow(/eligible/);
});

it('re-evaluates pending requests on role edits without converting an outage to a rejection', async () => {
  const { t, owner, guest, eventId, enable, link, addon } = await fixture();
  const config = {
    ...guild,
    guildIcon: 'abc123',
    admissionEnabled: true,
    admissionMode: 'approval' as const,
  };
  await enable(config);
  await link('1');
  provider.mockImplementation(async () => Response.json({ roles: [] }));
  expect(await guest.auth.action(admission.preview, { eventId })).toMatchObject(
    { guildIcon: 'https://cdn.discordapp.com/icons/123/abc123.png' }
  );
  const { applicationId } = await guest.auth.action(admission.apply, {
    eventId,
    answers: {},
  });
  provider.mockImplementation(async () => new Response(null, { status: 503 }));
  await owner.auth.mutation(api.addons.mutations.updateAddonConfig, {
    ...addon,
    config: { ...config, roleIds: ['7', '8'] },
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const history = async () =>
    (
      await guest.auth.query(api.eventApplications.queries.history, {
        eventId,
        paginationOpts: { cursor: null, numItems: 2 },
      })
    ).page[0];
  expect(await history()).toMatchObject({
    _id: applicationId,
    status: 'PENDING',
  });
  provider.mockImplementation(async url =>
    Response.json(
      String(url).endsWith('/roles')
        ? [{ id: '7', name: 'Readers' }]
        : { roles: ['8'] }
    )
  );
  await owner.auth.mutation(api.addons.mutations.updateAddonConfig, {
    ...addon,
    config: { ...config, roleIds: ['7'] },
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await history()).toMatchObject({ status: 'DECLINED' });
});

it('approves an ordinary applicant with a continuing audience after applications close without checking Discord', async () => {
  const { t, guest, owner, eventId, enable, link } = await fixture();
  await enable({ ...guild, admissionEnabled: true });
  await link('1');
  await t.run(ctx =>
    ctx.db.patch(eventId, { visibility: 'PUBLIC', admissionPolicy: 'APPLY' })
  );
  const { applicationId } = await guest.auth.mutation(
    api.eventApplications.mutations.submit,
    { eventId, answers: {} }
  );
  await t.run(ctx =>
    ctx.db.patch(eventId, { admissionPolicy: 'INVITATION_ONLY' })
  );
  expect(
    await owner.auth.action(admission.approve, { applicationId })
  ).toMatchObject({ status: 'APPROVED' });
  expect(provider).not.toHaveBeenCalled();
});

it('offers Discord admission on independently visible invitation-only logistics without exposing roles', async () => {
  const { t, eventId, guest, enable } = await fixture();
  await t.run(ctx =>
    ctx.db.patch(eventId, {
      visibility: 'PUBLIC',
      admissionPolicy: 'INVITATION_ONLY',
    })
  );
  const logistics = () =>
    guest.auth.query(api.events.queries.getEventLogistics, { eventId });
  expect((await logistics()).entryAction).toBe('INVITATION_ONLY');
  await enable({ ...guild, admissionEnabled: true, roleIds: ['7'] });
  expect(await logistics()).toMatchObject({
    entryAction: 'INVITATION_ONLY',
    discordAdmission: true,
  });
  expect(
    await t.query(api.events.queries.getEventLogistics, { eventId })
  ).toMatchObject({ entryAction: 'SIGN_IN' });
});
