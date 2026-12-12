import { afterEach, expect, it, vi } from 'vitest';
import { api, components, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

afterEach(() => vi.useRealTimers());

const config = {
  questions: [
    { id: 'answer', label: 'Answer', type: 'SHORT_ANSWER', required: false },
  ],
};

async function fixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'addon-group-owner');
  const member = await createAuthAccount(t, 'addon-group-member');
  const departed = await createAuthAccount(t, 'addon-group-departed');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Add-on Group',
  });
  for (const person of [member, departed]) {
    const invite = await owner.auth.mutation(
      api.groupInvites.mutations.sendGroupInvite,
      { groupId, inviteePersonId: person.personId }
    );
    await person.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
      inviteId: invite.inviteId,
    });
  }
  const created = await t.mutation(internal.groupEvents.creation.create, {
    groupId,
    personId: owner.personId,
    userId: owner.user._id,
    event: { title: 'Group Event add-ons' },
  });
  for (const person of [member, departed])
    await person.auth.mutation(api.events.mutations.joinDiscoverableEvent, {
      eventId: created.eventId,
    });
  await owner.auth.mutation(api.addons.mutations.enableAddon, {
    eventId: created.eventId,
    addonType: 'questionnaire',
    config,
  });
  await departed.auth.mutation(api.addons.mutations.setAddonData, {
    eventId: created.eventId,
    addonType: 'questionnaire',
    key: `response:${departed.personId}`,
    data: { answer: 'Earlier response' },
  });
  await departed.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId,
  });
  const invite = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId, inviteePersonId: departed.personId }
  );
  await departed.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invite.inviteId,
  });
  return {
    t,
    owner,
    member,
    departed,
    eventId: created.eventId,
    ownerMembershipId: created.membershipId,
  };
}

it('rejects stale add-on response updates and preserves current participant actions after Group rejoin', async () => {
  const f = await fixture();
  const args = {
    eventId: f.eventId,
    addonType: 'questionnaire',
    key: `response:${f.departed.personId}`,
  };
  await expect(
    f.departed.auth.mutation(api.addons.mutations.setAddonData, {
      ...args,
      data: { answer: 'Stale change' },
    })
  ).rejects.toThrow();
  await expect(
    f.departed.auth.mutation(api.addons.mutations.deleteAddonData, args)
  ).rejects.toThrow();
  await expect(
    f.departed.auth.mutation(api.addons.mutations.toggleAddonOptOut, {
      eventId: f.eventId,
      addonType: 'questionnaire',
    })
  ).rejects.toThrow();
  expect(
    await f.departed.auth.query(api.addons.queries.getAddonCompletionStatus, {
      eventId: f.eventId,
    })
  ).toBeNull();
  await f.member.auth.mutation(api.addons.mutations.setAddonData, {
    ...args,
    key: `response:${f.member.personId}`,
    data: { answer: 'Current response' },
  });
  expect(
    await f.member.auth.query(api.addons.queries.getMyAddonData, {
      eventId: f.eventId,
      addonType: 'questionnaire',
    })
  ).toMatchObject([{ data: { answer: 'Current response' } }]);
});

it('allows Group managers to configure and inspect add-ons without acquiring participant data', async () => {
  const f = await fixture();
  await f.t.run(ctx => ctx.db.delete(f.ownerMembershipId));
  await f.t.mutation(internal.addons.rest.enableAddon, {
    eventId: f.eventId,
    personId: f.owner.personId,
    addonType: 'questionnaire',
    config,
  });
  expect(
    await f.owner.auth.query(api.addons.queries.getAddonConfig, {
      eventId: f.eventId,
      addonType: 'questionnaire',
    })
  ).toMatchObject({ enabled: true });
  expect(
    await f.owner.auth.query(api.addons.queries.getEventAddons, {
      eventId: f.eventId,
    })
  ).toMatchObject([{ addonType: 'questionnaire', enabled: true }]);
  await expect(
    f.owner.auth.mutation(api.addons.mutations.setAddonData, {
      eventId: f.eventId,
      addonType: 'questionnaire',
      key: `response:${f.owner.personId}`,
      data: { answer: 'Unjoined manager' },
    })
  ).rejects.toThrow();
});

it('checks current participant authority before executing a custom field action', async () => {
  const f = await fixture();
  const addonType = 'custom:participant-barrier';
  await f.t.run(ctx =>
    ctx.db.insert('eventAddonConfigs', {
      eventId: f.eventId,
      addonType,
      enabled: true,
      config: {
        templateId: 'participant-barrier',
        template: {
          name: 'Action',
          description: '',
          iconName: 'List',
          sections: [
            {
              id: 'actions',
              title: 'Actions',
              fields: [
                {
                  id: 'submit',
                  label: 'Run action',
                  type: 'action_button',
                  required: false,
                  actions: [
                    {
                      type: 'set_addon_data',
                      key: 'action-result',
                      data: { ran: true },
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })
  );
  const args = { eventId: f.eventId, addonType, fieldId: 'submit' };
  await expect(
    f.departed.auth.mutation(api.addons.mutations.executeFieldActions, args)
  ).rejects.toThrow('not a member');
  await expect(
    f.member.auth.mutation(api.addons.mutations.executeFieldActions, args)
  ).resolves.toEqual({ success: true });
  expect(
    await f.member.auth.query(api.addons.queries.getAddonDataByKey, {
      eventId: f.eventId,
      addonType,
      key: 'action-result',
    })
  ).toMatchObject({ data: { ran: true } });
});

it('completes an add-on when all current participants respond before departed rows are cleaned', async () => {
  const f = await fixture();
  const addonType = 'custom:current-responses';
  await f.t.run(ctx =>
    ctx.db.insert('eventAddonConfigs', {
      eventId: f.eventId,
      addonType,
      enabled: true,
      config: {
        templateId: 'current-responses',
        template: {
          name: 'Responses',
          description: '',
          iconName: 'List',
          sections: [
            {
              id: 'response',
              title: 'Response',
              fields: [
                { id: 'ready', label: 'Ready', type: 'yesno', required: false },
              ],
            },
          ],
          automations: [
            {
              id: 'all',
              name: 'All current responses',
              enabled: true,
              trigger: { type: 'all_responses_in' },
              conditions: [],
              actions: [
                {
                  type: 'set_addon_data',
                  key: 'all-current',
                  data: { complete: true },
                },
              ],
            },
          ],
        },
      },
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })
  );
  for (const person of [f.owner, f.member])
    await person.auth.mutation(api.addons.mutations.setAddonData, {
      eventId: f.eventId,
      addonType,
      key: `response:${person.personId}`,
      data: { ready: true },
    });
  expect(
    await f.member.auth.query(api.addons.queries.getAddonDataByKey, {
      eventId: f.eventId,
      addonType,
      key: 'all-current',
    })
  ).toMatchObject({ data: { complete: true } });
});

it('releases Bring capacity from a departed membership before its claim record is cleaned', async () => {
  const f = await fixture();
  await f.owner.auth.mutation(api.addons.mutations.enableAddon, {
    eventId: f.eventId,
    addonType: 'bring-list',
    config: { items: [{ id: 'snacks', name: 'Snacks', quantity: 1 }] },
  });
  await f.t.run(ctx =>
    ctx.db.insert('addonData', {
      eventId: f.eventId,
      addonType: 'bring-list',
      key: `claims:${f.departed.personId}`,
      data: { snacks: 1 },
      createdBy: f.departed.personId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })
  );
  await expect(
    f.member.auth.mutation(api.addons.mutations.setAddonData, {
      eventId: f.eventId,
      addonType: 'bring-list',
      key: `claims:${f.member.personId}`,
      data: { snacks: 1 },
    })
  ).resolves.toMatchObject({ created: true });
  const visible = await f.member.auth.query(api.addons.queries.getAddonData, {
    eventId: f.eventId,
    addonType: 'bring-list',
  });
  expect(visible.map(entry => entry.key)).toEqual([
    `claims:${f.member.personId}`,
  ]);
  expect(
    await f.owner.auth.query(api.addons.queries.getAddonDataByKey, {
      eventId: f.eventId,
      addonType: 'bring-list',
      key: `claims:${f.departed.personId}`,
    })
  ).toBeNull();
});

it.each(['v1', 'v2'])(
  'enforces %s add-on access with derived configuration authority and actual participation',
  async version => {
    const f = await fixture();
    const requestFor = async (actor: typeof f.owner) => {
      const rawKey = `grp_group_addons_${version}_${actor.user._id}`;
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(rawKey)
      );
      await f.t.mutation(components.betterAuth.adapter.create, {
        input: {
          model: 'apikey',
          data: {
            userId: actor.user._id,
            key: btoa(String.fromCharCode(...new Uint8Array(digest)))
              .replace(/\+/g, '-')
              .replace(/\//g, '_')
              .replace(/=+$/, ''),
            createdAt: Date.now(),
            updatedAt: Date.now(),
            enabled: true,
          },
        },
      });
      return (path: string, method = 'GET', body?: unknown) =>
        f.t.fetch(`/api/${version}/events/${f.eventId}/addons${path}`, {
          method,
          headers: { 'x-api-key': rawKey, 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
    };
    const owner = await requestFor(f.owner);
    const member = await requestFor(f.member);
    const departed = await requestFor(f.departed);
    await f.t.run(ctx => ctx.db.delete(f.ownerMembershipId));
    for (const query of [
      '',
      '?pagination=cursor&limit=1',
      '/questionnaire/data',
      '/questionnaire/data?pagination=cursor&limit=1',
    ]) {
      const managerRead = await owner(query);
      expect(managerRead.status, await managerRead.clone().text()).toBe(200);
      expect((await departed(query)).status).toBe(403);
      expect((await member(query)).status).toBe(200);
    }
    expect(
      (await owner('/questionnaire/enable', 'POST', { config })).status
    ).toBe(200);
    const participantPath = `/questionnaire/data/${encodeURIComponent(`response:${f.owner.personId}`)}`;
    expect(
      (
        await owner(participantPath, 'PUT', {
          data: { answer: 'No attendance' },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await departed(
          `/questionnaire/data/${encodeURIComponent(`response:${f.departed.personId}`)}`,
          'PUT',
          { data: { answer: 'Retired attendance' } }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await member(
          `/questionnaire/data/${encodeURIComponent(`response:${f.member.personId}`)}`,
          'PUT',
          { data: { answer: 'Current response' } }
        )
      ).status
    ).toBe(200);
  }
);

it('rechecks add-on reads and participation when membership ends after transport preflight', async () => {
  const f = await fixture();
  const actor = { eventId: f.eventId, personId: f.member.personId };
  expect(await f.t.query(internal.addons.rest.getAccess, actor)).toMatchObject({
    canRead: true,
    canParticipate: true,
  });
  const groupId = (
    await f.member.auth.query(api.events.queries.getEventHeader, {
      eventId: f.eventId,
    })
  ).event.groupId!;
  await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId,
  });
  await expect(
    f.t.query(internal.addons.rest.listEventAddons, actor)
  ).rejects.toThrow();
  await expect(
    f.t.query(internal.addons.rest.listEventAddonsPage, {
      ...actor,
      limit: 1,
      cursor: null,
    })
  ).rejects.toThrow();
  await expect(
    f.t.query(internal.addons.rest.getAddonData, {
      ...actor,
      addonType: 'questionnaire',
    })
  ).rejects.toThrow();
  await expect(
    f.t.query(internal.addons.rest.participantDataPage, {
      ...actor,
      addonType: 'questionnaire',
      limit: 1,
      cursor: null,
    })
  ).rejects.toThrow();
  await expect(
    f.t.mutation(internal.addons.rest.participate, {
      ...actor,
      addonType: 'questionnaire',
      action: 'respond',
      data: { answer: 'Stale preflight' },
    })
  ).rejects.toThrow();
});

it('a fresh Event join does not restore earlier responses, claims, votes or completion', async () => {
  const f = await fixture();
  const key = `response:${f.departed.personId}`;
  const original = await f.t.run(ctx =>
    ctx.db
      .query('addonData')
      .withIndex('by_event_addon_key', q =>
        q
          .eq('eventId', f.eventId)
          .eq('addonType', 'questionnaire')
          .eq('key', key)
      )
      .unique()
  );
  await f.t.run(async ctx => {
    for (const participantKey of [
      `claims:${f.departed.personId}`,
      `vote:choice:${f.departed.personId}`,
      `toggle:ready:${f.departed.personId}`,
    ])
      await ctx.db.insert('addonData', {
        eventId: f.eventId,
        addonType: 'questionnaire',
        key: participantKey,
        data: { ready: true },
        createdBy: f.departed.personId,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
  });
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  vi.setSystemTime(Date.now() + 100);
  await f.departed.auth.mutation(api.events.mutations.joinDiscoverableEvent, {
    eventId: f.eventId,
  });
  expect(
    await f.departed.auth.query(api.addons.queries.getMyAddonData, {
      eventId: f.eventId,
      addonType: 'questionnaire',
    })
  ).toEqual([]);
  expect(
    await f.departed.auth.query(api.addons.queries.getAddonDataByKey, {
      eventId: f.eventId,
      addonType: 'questionnaire',
      key,
    })
  ).toBeNull();
  expect(
    (
      await f.departed.auth.query(api.addons.queries.getAddonCompletionStatus, {
        eventId: f.eventId,
      })
    )?.addons
  ).toContainEqual({ addonType: 'questionnaire', completed: false });
  expect(await f.t.run(ctx => ctx.db.get(original!._id))).not.toBeNull();
  await f.departed.auth.mutation(api.addons.mutations.setAddonData, {
    eventId: f.eventId,
    addonType: 'questionnaire',
    key,
    data: { answer: 'Fresh answer' },
  });
  expect(
    await f.departed.auth.query(api.addons.queries.getMyAddonData, {
      eventId: f.eventId,
      addonType: 'questionnaire',
    })
  ).toMatchObject([{ data: { answer: 'Fresh answer' } }]);
  expect(
    (
      await f.departed.auth.query(api.addons.queries.getAddonCompletionStatus, {
        eventId: f.eventId,
      })
    )?.addons
  ).toContainEqual({ addonType: 'questionnaire', completed: true });
});

it('fresh registration leaves old claims out of capacity and permits a new explicit claim', async () => {
  const f = await fixture();
  await f.owner.auth.mutation(api.addons.mutations.enableAddon, {
    eventId: f.eventId,
    addonType: 'bring-list',
    config: { items: [{ id: 'snacks', name: 'Snacks', quantity: 1 }] },
  });
  await f.t.run(ctx =>
    ctx.db.insert('addonData', {
      eventId: f.eventId,
      addonType: 'bring-list',
      key: `claims:${f.departed.personId}`,
      data: { snacks: 1 },
      createdBy: f.departed.personId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })
  );
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  vi.setSystemTime(Date.now() + 100);
  await f.departed.auth.mutation(api.events.mutations.joinDiscoverableEvent, {
    eventId: f.eventId,
  });
  const args = {
    eventId: f.eventId,
    addonType: 'bring-list',
    key: `claims:${f.member.personId}`,
  };
  await f.member.auth.mutation(api.addons.mutations.setAddonData, {
    ...args,
    data: { snacks: 1 },
  });
  await expect(
    f.departed.auth.mutation(api.addons.mutations.setAddonData, {
      ...args,
      key: `claims:${f.departed.personId}`,
      data: { snacks: 1 },
    })
  ).rejects.toThrow('Not enough');
  await f.member.auth.mutation(api.addons.mutations.deleteAddonData, args);
  await f.departed.auth.mutation(api.addons.mutations.setAddonData, {
    ...args,
    key: `claims:${f.departed.personId}`,
    data: { snacks: 1 },
  });
  expect(
    await f.owner.auth.query(api.addons.queries.getAddonData, {
      eventId: f.eventId,
      addonType: 'bring-list',
    })
  ).toMatchObject([
    { key: `claims:${f.departed.personId}`, data: { snacks: 1 } },
  ]);
});

it('keeps current legacy responses and preserves stored completed history', async () => {
  const f = await fixture();
  const key = `response:${f.member.personId}`;
  const row = await f.t.run(async ctx => {
    const membership = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', f.member.personId).eq('eventId', f.eventId)
      )
      .unique();
    return ctx.db.insert('addonData', {
      eventId: f.eventId,
      addonType: 'questionnaire',
      key,
      data: { answer: 'Legacy answer' },
      createdBy: f.member.personId,
      createdAt: Date.now(),
      updatedAt: Math.max(Date.now(), membership!._creationTime),
    });
  });
  expect(
    await f.member.auth.query(api.addons.queries.getAddonDataByKey, {
      eventId: f.eventId,
      addonType: 'questionnaire',
      key,
    })
  ).toMatchObject({ _id: row });
  await f.t.run(ctx => ctx.db.patch(f.eventId, { completedAt: Date.now() }));
  const groupId = await f.t.run(
    async ctx => (await ctx.db.get(f.eventId))!.groupId!
  );
  await f.member.auth.mutation(api.groupModeration.mutations.leaveGroup, {
    groupId,
  });
  await f.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await f.t.run(ctx => ctx.db.get(row))).toMatchObject({
    _id: row,
    data: { answer: 'Legacy answer' },
  });
});
