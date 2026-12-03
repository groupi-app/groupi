import { afterEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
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
