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
    eventTitle: 'Private retreat',
  });
  const attendee = await createAuthAccount(
    t,
    'discord-retreat',
    event.personId
  );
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
  const startsAt = Date.now() + 60 * 60 * 1000;
  const options = await t.run(ctx =>
    Promise.all(
      [startsAt, startsAt + 60_000].map(dateTime =>
        ctx.db.insert('potentialDateTimes', {
          eventId: event.eventId,
          dateTime,
        })
      )
    )
  );
  let nextId = 100;

  async function interact(
    type: number,
    data: object,
    {
      id = String(nextId++),
      timestamp = Math.floor(Date.now() / 1000),
      token,
    }: { id?: string; timestamp?: number; token?: string } = {}
  ) {
    const body = JSON.stringify({
      application_id: applicationId,
      type,
      id,
      token,
      user: { id: discordUserId },
      data,
    });
    const signature = await crypto.subtle.sign(
      'Ed25519',
      keys.privateKey,
      new TextEncoder().encode(String(timestamp) + body)
    );
    return t.fetch('/discord/interactions', {
      method: 'POST',
      body,
      headers: {
        'X-Signature-Ed25519': hex(signature),
        'X-Signature-Timestamp': String(timestamp),
      },
    });
  }
  return { t, event, attendee, options, startsAt, interact };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('privately opens the attendee’s saved availability from slash command discovery', async () => {
  const { event, attendee, options, interact } = await setup();
  await attendee.auth.mutation(api.availability.mutations.submitAvailability, {
    eventId: event.eventId,
    responses: [
      { potentialDateTimeId: options[0], status: 'MAYBE', note: 'After work' },
    ],
  });

  const picker = await (
    await interact(2, {
      name: 'event',
      options: [{ type: 1, name: 'availability' }],
    })
  ).json();
  expect(picker).toMatchObject({ type: 4, data: { flags: 64 } });
  const menu = picker.data.components[0].components[0];
  expect(menu.options).toEqual([
    { label: 'Private retreat', value: event.eventId },
  ]);

  const editor = await (
    await interact(3, {
      custom_id: menu.custom_id,
      values: [event.eventId],
    })
  ).json();

  expect(editor).toMatchObject({ type: 7 });
  expect(editor.data.content).toContain('Private retreat');
  expect(editor.data.content).toContain('Maybe');
  expect(editor.data.content).toContain('Unanswered');
  expect(editor.data.components[0].components[0].options).toContainEqual({
    label: 'Maybe',
    value: 'MAYBE',
    default: true,
  });
});

it('acknowledges a private editor selection and updates the attached picker', async () => {
  const { t, event, interact } = await setup();
  const picker = await (
    await interact(2, {
      name: 'event',
      options: [{ type: 1, name: 'availability' }],
    })
  ).json();
  const provider = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ id: 'editor' }));
  vi.stubGlobal('fetch', provider);
  vi.useFakeTimers();
  try {
    const ack = await interact(
      3,
      {
        custom_id: picker.data.components[0].components[0].custom_id,
        values: [event.eventId],
      },
      { token: 'private-picker-token' }
    );
    expect(await ack.json()).toEqual({ type: 6 });
    expect(provider).not.toHaveBeenCalled();
    // Stop after the editor response. The editor itself expires later.
    await vi.advanceTimersByTimeAsync(600);
    await t.finishInProgressScheduledFunctions();
    expect(provider).toHaveBeenCalledOnce();
    const [url, init] = provider.mock.calls[0];
    expect(url).toMatch(/private-picker-token\/messages\/@original$/);
    expect(init?.method).toBe('PATCH');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      content: expect.stringContaining('Availability for Private retreat'),
    });
  } finally {
    vi.useRealTimers();
  }
});

it('saves answers from multiple Discord pages together and ignores a replayed save', async () => {
  const { t, event, attendee, options, startsAt, interact } = await setup();
  const additional = await t.run(ctx =>
    Promise.all(
      [2, 3, 4].map(index =>
        ctx.db.insert('potentialDateTimes', {
          eventId: event.eventId,
          dateTime: startsAt + index * 60_000,
        })
      )
    )
  );
  await attendee.auth.mutation(api.availability.mutations.submitAvailability, {
    eventId: event.eventId,
    responses: [
      { potentialDateTimeId: options[0], status: 'MAYBE', note: 'After work' },
    ],
  });
  async function currentAnswers() {
    const data = await attendee.auth.query(
      api.availability.queries.getEventAvailabilityData,
      { eventId: event.eventId }
    );
    return data.potentialDateTimes.flatMap(date =>
      date.availabilities.map(response => [
        date._id,
        response.status,
        response.note,
      ])
    );
  }

  const editor = await (
    await interact(3, {
      custom_id: `groupi:event:availability:${event.eventId}`,
    })
  ).json();
  expect(editor).toMatchObject({ type: 4, data: { flags: 64 } });
  const first = await (
    await interact(
      3,
      {
        custom_id: editor.data.components[0].components[0].custom_id,
        values: ['YES'],
      },
      { id: '501' }
    )
  ).json();
  expect(first.data.content).toContain('· Yes');
  expect(first.type).toBe(7);
  expect(await currentAnswers()).toEqual([[options[0], 'MAYBE', 'After work']]);
  const repeated = await (
    await interact(
      3,
      {
        custom_id: editor.data.components[0].components[0].custom_id,
        values: ['YES'],
      },
      { id: '501' }
    )
  ).json();
  expect(repeated).toEqual(first);

  const secondPage = await (
    await interact(3, {
      custom_id: first.data.components[4].components[0].custom_id,
    })
  ).json();
  expect(secondPage.data.content).toContain('Page 2 of 2');
  const second = await (
    await interact(3, {
      custom_id: secondPage.data.components[0].components[0].custom_id,
      values: ['NO'],
    })
  ).json();
  const save = {
    custom_id: second.data.components[1].components[1].custom_id,
  };
  const saving = await (await interact(3, save, { id: '502' })).json();
  expect(saving).toMatchObject({
    type: 7,
    data: { content: 'Your availability was saved in Groupi.', components: [] },
  });
  expect(await currentAnswers()).toEqual([
    [options[0], 'YES', 'After work'],
    [additional[2], 'NO', undefined],
  ]);

  await attendee.auth.mutation(api.availability.mutations.submitAvailability, {
    eventId: event.eventId,
    responses: [
      { potentialDateTimeId: options[0], status: 'NO', note: 'After work' },
    ],
  });
  expect(await (await interact(3, save, { id: '502' })).json()).toEqual(saving);
  expect(await currentAnswers()).toEqual([
    [options[0], 'NO', 'After work'],
    [additional[2], 'NO', undefined],
  ]);
});

it('treats a replayed edit as stale after a proposal is removed', async () => {
  const { t, event, attendee, options, interact } = await setup();
  const editor = await (
    await interact(3, {
      custom_id: `groupi:event:availability:${event.eventId}`,
    })
  ).json();
  const choice = {
    custom_id: editor.data.components[0].components[0].custom_id,
    values: ['YES'],
  };
  expect((await (await interact(3, choice, { id: '601' })).json()).type).toBe(
    7
  );
  await t.run(ctx => ctx.db.delete(options[1]));
  const stale = await (await interact(3, choice, { id: '601' })).json();
  expect(stale).toMatchObject({ type: 4, data: { flags: 64, components: [] } });
  expect(stale.data.content).toContain('out of date');

  const current = await attendee.auth.query(
    api.availability.queries.getEventAvailabilityData,
    { eventId: event.eventId }
  );
  expect(current.potentialDateTimes[0].availabilities).toEqual([]);
});

it('leaves voting closed and a confirmed date intact when a Discord draft is submitted', async () => {
  const { t, event, attendee, startsAt, interact } = await setup();
  const editor = await (
    await interact(3, {
      custom_id: `groupi:event:availability:${event.eventId}`,
    })
  ).json();
  const selected = await (
    await interact(3, {
      custom_id: editor.data.components[0].components[0].custom_id,
      values: ['MAYBE'],
    })
  ).json();

  await t.run(ctx => ctx.db.patch(event.eventId, { chosenDateTime: startsAt }));
  const closed = await (
    await interact(3, {
      custom_id: selected.data.components[2].components[0].custom_id,
    })
  ).json();
  expect(closed).toMatchObject({
    type: 7,
    data: {
      content: `Voting has closed. The confirmed date is <t:${Math.floor(startsAt / 1000)}:f>.`,
      components: [
        { components: [{ label: 'Yes' }, { label: 'Maybe' }, { label: 'No' }] },
      ],
    },
  });

  const current = await attendee.auth.query(
    api.availability.queries.getEventAvailabilityData,
    { eventId: event.eventId }
  );
  expect(
    current.potentialDateTimes.flatMap(date => date.availabilities)
  ).toEqual([]);
  const stored = await t.run(ctx => ctx.db.get(event.eventId));
  expect(stored?.chosenDateTime).toBe(startsAt);
});

it('responds privately without current event details after membership is removed', async () => {
  const { t, event, startsAt, interact } = await setup();
  const editor = await (
    await interact(3, {
      custom_id: `groupi:event:availability:${event.eventId}`,
    })
  ).json();
  await t.run(async ctx => {
    await ctx.db.delete(event.membershipId);
    await ctx.db.patch(event.eventId, { chosenDateTime: startsAt });
  });
  const save = { custom_id: editor.data.components[2].components[0].custom_id };
  const refused = await (await interact(3, save)).json();
  expect(refused).toMatchObject({
    type: 4,
    data: {
      flags: 64,
      content: 'You no longer have access to this event in Groupi.',
      components: [],
    },
  });
  const stale = await interact(3, save, {
    timestamp: Math.floor(Date.now() / 1000) - 301,
  });
  expect(stale.status).toBe(401);
});
