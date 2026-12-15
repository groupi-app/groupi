import { afterEach, expect, it, vi } from 'vitest';
import { api, components } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestEventWithUser, createTestInstance } from './test_helpers';

const discordUserId = '111111111111111111';

function hex(value: ArrayBuffer) {
  return Array.from(new Uint8Array(value), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

async function setup() {
  const t = createTestInstance();
  registerBetterAuth(t);
  const keys = await crypto.subtle.generateKey('Ed25519', true, [
    'sign',
    'verify',
  ]);
  const applicationId = '123456789123456788';
  vi.stubEnv('DISCORD_CLIENT_ID', applicationId);
  vi.stubEnv(
    'DISCORD_PUBLIC_KEY',
    hex(await crypto.subtle.exportKey('raw', keys.publicKey))
  );
  const event = await createTestEventWithUser(t, {
    eventTitle: 'Private picnic',
    userRole: 'ATTENDEE',
    rsvpStatus: 'PENDING',
  });
  const attendee = await createAuthAccount(t, 'discord-rsvp', event.personId);
  await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: 'account',
      data: {
        providerId: 'discord',
        accountId: discordUserId,
        userId: attendee.user._id,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    },
  });
  await t.run(async ctx => {
    await ctx.db.patch(event.eventId, {
      chosenDateTime: Date.now() + 60_000,
    });
    await ctx.db.patch(event.membershipId, { rsvpNote: 'Bringing snacks' });
  });

  async function requestInteraction(payload: object, transmitted = payload) {
    const body = JSON.stringify({ application_id: applicationId, ...payload });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await crypto.subtle.sign(
      'Ed25519',
      keys.privateKey,
      new TextEncoder().encode(timestamp + body)
    );
    return t.fetch('/discord/interactions', {
      method: 'POST',
      body: JSON.stringify({ application_id: applicationId, ...transmitted }),
      headers: {
        'X-Signature-Ed25519': hex(signature),
        'X-Signature-Timestamp': timestamp,
      },
    });
  }

  function command(answer: string, id: string) {
    return {
      id,
      type: 2,
      member: { user: { id: discordUserId } },
      data: {
        name: 'event',
        options: [
          {
            type: 1,
            name: 'rsvp',
            options: [
              { type: 3, name: 'event', value: event.eventId },
              { type: 3, name: 'answer', value: answer },
            ],
          },
        ],
      },
    };
  }

  async function getMembership() {
    const result = await attendee.auth.query(
      api.events.queries.getEventAttendeesData,
      {
        eventId: event.eventId,
      }
    );
    return result.userMembership;
  }

  return { t, event, requestInteraction, command, getMembership };
}

afterEach(() => vi.unstubAllEnvs());

it('privately saves Yes, changes to Maybe and No, and does not reapply an older delivery', async () => {
  const { requestInteraction, command, getMembership } = await setup();
  const yes = command('YES', '900001');
  const first = await (await requestInteraction(yes)).json();
  expect(first).toMatchObject({
    type: 4,
    data: { flags: 64, content: 'Your RSVP was saved as **Yes**.' },
  });
  expect(await getMembership()).toMatchObject({
    rsvpStatus: 'YES',
    rsvpNote: 'Bringing snacks',
  });

  const maybeButton = first.data.components[0].components.find(
    (button: { label: string }) => button.label === 'Maybe'
  );
  const maybe = {
    id: '900002',
    type: 3,
    user: { id: discordUserId },
    data: { custom_id: maybeButton.custom_id },
  };
  const maybeReply = await (await requestInteraction(maybe)).json();
  expect(maybeReply).toMatchObject({
    type: 4,
    data: { flags: 64, content: 'Your RSVP was saved as **Maybe**.' },
  });
  const maybeMembership = await getMembership();
  expect(maybeMembership.rsvpStatus).toBe('MAYBE');

  expect(await (await requestInteraction(yes)).json()).toEqual(first);
  expect(await (await requestInteraction(maybe)).json()).toEqual(maybeReply);
  expect(await getMembership()).toEqual(maybeMembership);

  const no = command('NO', '900003');
  const tampered = await requestInteraction(no, command('YES', '900003'));
  expect(tampered.status).toBe(401);
  expect(await getMembership()).toEqual(maybeMembership);

  const noReply = await (await requestInteraction(no)).json();
  expect(noReply).toMatchObject({
    type: 4,
    data: { flags: 64, content: 'Your RSVP was saved as **No**.' },
  });
  expect((await getMembership()).rsvpStatus).toBe('NO');
});

it('requires a fresh RSVP choice when the event shown by a button moves', async () => {
  const { t, event, requestInteraction, command, getMembership } =
    await setup();
  const first = await (
    await requestInteraction(command('YES', '900021'))
  ).json();
  const button = first.data.components[0].components[2];
  const newDate = Date.now() + 120_000;
  await t.run(ctx => ctx.db.patch(event.eventId, { chosenDateTime: newDate }));
  const component = { id: '900022', type: 3, user: { id: discordUserId } };
  const stale = await (
    await requestInteraction({
      ...component,
      data: { custom_id: button.custom_id },
    })
  ).json();
  expect(stale).toMatchObject({
    type: 4,
    data: {
      flags: 64,
      content: expect.stringContaining(`<t:${Math.floor(newDate / 1000)}:F>`),
    },
  });
  expect((await getMembership()).rsvpStatus).toBe('YES');
  const freshButton = stale.data.components[0].components[2];
  await requestInteraction({
    ...component,
    id: '900023',
    data: { custom_id: freshButton.custom_id },
  });
  expect((await getMembership()).rsvpStatus).toBe('NO');
});

it('shows only eligible events in autocomplete and withholds all RSVP details after membership is lost', async () => {
  const { t, event, requestInteraction, command } = await setup();
  const unrelated = await createTestEventWithUser(t, {
    eventTitle: 'Private trip',
  });
  await t.run(ctx =>
    ctx.db.patch(unrelated.eventId, { chosenDateTime: Date.now() + 60_000 })
  );

  const autocomplete = {
    id: '900010',
    type: 4,
    user: { id: discordUserId },
    data: {
      name: 'event',
      options: [
        {
          type: 1,
          name: 'rsvp',
          options: [
            { type: 3, name: 'event', focused: true, value: 'private' },
          ],
        },
      ],
    },
  };

  expect(await (await requestInteraction(autocomplete)).json()).toEqual({
    type: 8,
    data: { choices: [{ name: 'Private picnic', value: event.eventId }] },
  });

  const yes = command('YES', '900011');
  const first = await (await requestInteraction(yes)).json();
  const button = first.data.components[0].components[0];
  await t.run(ctx => ctx.db.delete(event.membershipId));

  expect(await (await requestInteraction(autocomplete)).json()).toEqual({
    type: 8,
    data: { choices: [] },
  });

  for (const request of [
    yes,
    command('NO', '900012'),
    {
      id: '900013',
      type: 3,
      user: { id: discordUserId },
      data: { custom_id: button.custom_id },
    },
  ]) {
    const reply = await (await requestInteraction(request)).json();
    expect(reply).toMatchObject({
      type: 4,
      data: {
        flags: 64,
        content:
          'This RSVP is unavailable. Open the event in Groupi to check your access.',
        components: [],
      },
    });
  }
});
