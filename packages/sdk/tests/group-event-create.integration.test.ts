import { afterEach, expect, it, vi } from 'vitest';
import { api, components } from '../../../convex/_generated/api';
import {
  createAuthAccount,
  registerBetterAuth,
} from '../../../convex/tests/auth.helpers';
import { createTestInstance } from '../../../convex/tests/test_helpers';
import { Groupi } from '../src/index.js';

afterEach(() => vi.unstubAllGlobals());

it('uses generated Group creation input through real authenticated HTTP with replay', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'sdk-group-event-owner');
  const key = 'grp_sdk_group_event_creation';
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(key)
  );
  await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: 'apikey',
      data: {
        userId: owner.user._id,
        key: Buffer.from(hash).toString('base64url'),
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    },
  });
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'SDK community',
  });
  vi.stubGlobal(
    'fetch',
    async (url: string | URL | Request, init?: RequestInit) => {
      const target = new URL(
        typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
      );
      return t.fetch(target.pathname + target.search, init);
    }
  );
  const client = new Groupi({
    instance: 'https://some.convex.site',
    credential: { type: 'apiKey', key },
    retries: 0,
  });
  const input = {
    body: { title: 'SDK Group plans', category: 'GROUP' as const, groupId },
  };
  const options = { idempotencyKey: `${Date.now()}.${crypto.randomUUID()}` };
  const created = await client.createEvent(input, options);
  expect(await client.createEvent(input, options)).toEqual(created);
  expect(
    await client.getEvent({ path: { eventId: created.eventId } })
  ).toMatchObject({
    category: 'GROUP',
    groupId,
    viewerAuthority: {
      effectiveRole: 'ORGANIZER',
      derivedFromGroup: true,
      participation: {
        membershipId: created.membershipId,
        rsvpStatus: 'PENDING',
      },
    },
  });
  expect(
    await owner.auth.query(api.groupEvents.queries.getEventContext, {
      eventId: created.eventId,
    })
  ).toMatchObject({
    groupId,
    effectiveRole: 'ORGANIZER',
    membershipId: created.membershipId,
  });
  expect(await t.run(ctx => ctx.db.get(created.membershipId))).toMatchObject({
    role: 'ORGANIZER',
    rsvpStatus: 'PENDING',
  });
});
