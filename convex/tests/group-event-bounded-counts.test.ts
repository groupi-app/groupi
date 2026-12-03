import { afterEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount } from './auth.helpers';
import {
  setup,
  authorize,
  token,
  exchange,
} from './delegated-protocol.helpers';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('projects active Group counts through selected bounded and delegated list scopes before cleanup', async () => {
  const f = await setup();
  const groupId = await f.owner.auth.mutation(
    api.groups.mutations.createGroup,
    { name: 'Scoped attendance' }
  );
  const created = await f.t.mutation(internal.groupEvents.creation.create, {
    personId: f.owner.personId,
    userId: f.owner.user._id,
    groupId,
    event: { title: 'Group plans' },
  });
  const other = await f.owner.auth.mutation(api.events.mutations.createEvent, {
    title: 'Unselected plans',
  });
  const departing = await createAuthAccount(f.t, 'bounded-count-departing');
  const invitation = await f.owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId, inviteePersonId: departing.personId }
  );
  await departing.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invitation.inviteId,
  });
  const participation = await departing.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId: created.eventId }
  );
  // Model the committed Group membership barrier before Event cleanup runs.
  await f.t.run(async ctx => {
    const membership = await ctx.db
      .query('groupMemberships')
      .withIndex('by_groupId_and_personId', q =>
        q.eq('groupId', groupId).eq('personId', departing.personId)
      )
      .unique();
    if (!membership) throw new Error('Fixture Group membership missing');
    await ctx.db.delete(membership._id);
  });
  expect(
    await f.t.run(ctx => ctx.db.get(participation.membershipId))
  ).not.toBeNull();
  expect((await f.t.run(ctx => ctx.db.get(created.eventId)))?.memberCount).toBe(
    2
  );
  const selector = {
    kind: 'selected' as const,
    eventIds: [created.eventId, f.event.eventId],
  };
  const requests: { headers: Record<string, string>; human: boolean }[] = [];
  for (const principalKind of ['user', 'integration'] as const) {
    const issued = await f.owner.auth.mutation(
      api.authorization.mutations.issue,
      {
        name: `Counts ${principalKind}`,
        principalKind,
        actions: ['events.read'],
        selector,
      }
    );
    requests.push({
      headers: { 'x-api-key': issued.key },
      human: principalKind === 'user',
    });
  }
  const approval = await authorize(f, {
    scopes: 'openid events.read',
    actions: ['events.read'],
    selector,
    background: false,
  });
  const tokens = await (
    await token(f.t, exchange(f.appId, approval.code))
  ).json();
  requests.push({
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    human: true,
  });
  for (const request of requests) {
    const response = await f.t.fetch('/api/v2/events', {
      headers: request.headers,
    });
    expect(response.status, await response.clone().text()).toBe(200);
    const events = await response.json();
    expect(events.map((event: { id: string }) => event.id)).toEqual(
      selector.eventIds
    );
    expect(events[0]).toMatchObject({
      id: created.eventId,
      memberCount: 1,
      userRole: request.human ? 'ORGANIZER' : null,
      userRsvpStatus: request.human ? 'PENDING' : null,
    });
    expect(events[1]).toMatchObject({ id: f.event.eventId, memberCount: 1 });
    const denied = await f.t.fetch(`/api/v2/events/${other.eventId}`, {
      headers: request.headers,
    });
    expect(denied.status).toBe(403);
  }
});
