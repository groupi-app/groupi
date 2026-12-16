import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

const events = api.events.mutations;
const guests = api.groupEvents.guestMutations;
const organizers = api.groupEvents.organizerMutations;
const paginationOpts = { numItems: 20, cursor: null };

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  // Each fixture owns a separate in-memory store. Discard pending deliveries
  // with the fixture so that no scheduled work survives a failed attempt.
  vi.clearAllTimers();
  vi.useRealTimers();
});

async function people() {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'journey-owner');
  const moderator = await createAuthAccount(t, 'journey-moderator');
  const attendee = await createAuthAccount(t, 'journey-attendee');
  const outsider = await createAuthAccount(t, 'journey-outsider');
  return { t, owner, moderator, attendee, outsider };
}

it('enforces Organizer, Moderator and Attendee permissions throughout an Event', async () => {
  const { owner, moderator, attendee } = await people();
  const { eventId } = await owner.auth.mutation(events.createEvent, {
    title: 'Fixture Event',
  });
  const invitation = await owner.auth.mutation(
    api.invites.mutations.createInvite,
    {
      eventId,
      name: 'Fixture admission',
    }
  );
  for (const person of [moderator, attendee]) {
    await person.auth.mutation(api.invites.mutations.acceptInvite, {
      token: invitation.invite.token,
    });
  }
  const header = (person = owner) =>
    person.auth.query(api.events.queries.getEventHeader, { eventId });
  const moderatorMembership = (await header(moderator)).userMembership!;
  await owner.auth.mutation(events.updateMemberRole, {
    membershipId: moderatorMembership._id,
    newRole: 'MODERATOR',
  });
  await owner.auth.mutation(events.updateEvent, {
    eventId,
    title: 'Organizer edit',
  });
  expect((await header()).event.title).toBe('Organizer edit');
  await moderator.auth.mutation(events.updateEvent, {
    eventId,
    title: 'Moderator edit',
  });

  for (const person of [owner, moderator, attendee]) {
    await person.auth.mutation(events.updateRSVP, {
      eventId,
      rsvpStatus: 'YES',
    });
    expect((await header(person)).userMembership?.rsvpStatus).toBe('YES');
  }

  const permissions = { eventId, createPosts: 'ORGANIZER' as const };
  await owner.auth.mutation(events.updateEventPermissions, permissions);
  const before = await header();
  expect(before.event.title).toBe('Moderator edit');
  expect(before.permissions.createPosts).toBe('ORGANIZER');
  await expect(
    attendee.auth.mutation(events.updateEvent, {
      eventId,
      title: 'Denied edit',
    })
  ).rejects.toThrow('FORBIDDEN');
  for (const person of [moderator, attendee]) {
    await expect(
      person.auth.mutation(events.updateEventPermissions, {
        ...permissions,
        createPosts: 'EVERYONE',
      })
    ).rejects.toThrow('FORBIDDEN');
    await expect(
      person.auth.mutation(events.deleteEvent, { eventId })
    ).rejects.toThrow('FORBIDDEN');
  }
  expect(await header()).toEqual(before);
  await owner.auth.mutation(events.deleteEvent, { eventId });
  await expect(header()).rejects.toThrow('Event not found');
});

it('keeps Group membership and private content scoped to the invited account', async () => {
  const { owner, attendee, outsider } = await people();
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Fixture Group',
  });
  const { inviteId } = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    {
      groupId,
      inviteePersonId: attendee.personId,
    }
  );
  const accept = api.groupInvites.mutations.acceptGroupInvite;
  const roster = () =>
    owner.auth.query(api.groups.queries.listGroupMembers, {
      groupId,
      paginationOpts,
    });
  const initialRoster = await roster();
  await expect(outsider.auth.mutation(accept, { inviteId })).rejects.toThrow();
  expect(await roster()).toEqual(initialRoster);
  await attendee.auth.mutation(accept, { inviteId });

  const setRole = api.groupModeration.mutations.setGroupMemberRole;
  const promote = {
    groupId,
    personId: attendee.personId,
    role: 'MODERATOR' as const,
  };
  const joinedRoster = await roster();
  await expect(attendee.auth.mutation(setRole, promote)).rejects.toThrow();
  await expect(outsider.auth.mutation(setRole, promote)).rejects.toThrow();
  expect(await roster()).toEqual(joinedRoster);
  await owner.auth.mutation(setRole, promote);
  expect((await roster()).page).toContainEqual(
    expect.objectContaining({
      personId: attendee.personId,
      role: 'MODERATOR',
    })
  );

  const content = {
    groupId,
    title: 'Private Group post',
    content: 'Group discussion',
  };
  const postId = await attendee.auth.mutation(
    api.groupPosts.mutations.createPost,
    content
  );
  expect(
    await attendee.auth.query(api.groupPosts.queries.getPost, { postId })
  ).toMatchObject({ title: content.title });
  expect(
    await outsider.auth.query(api.groups.queries.getGroup, { groupId })
  ).toBeNull();
  await expect(
    outsider.auth.query(api.groupPosts.queries.getPost, { postId })
  ).rejects.toThrow();
  await expect(
    outsider.auth.mutation(api.groupPosts.mutations.deletePost, { postId })
  ).rejects.toThrow();
  expect(
    await owner.auth.query(api.groupPosts.queries.getPost, { postId })
  ).toMatchObject({ title: content.title });
});

it('admits a recipient-bound guest and keeps completed private discussion restricted', async () => {
  const { t, owner, attendee, outsider } = await people();
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Fixture Guest Group',
  });
  const { eventId } = await owner.auth.mutation(events.createEvent, {
    groupId,
    category: 'GROUP',
    title: 'Fixture Group Event',
  });
  const management = api.invites.groupGuestManagement;
  await owner.auth.mutation(management.setPolicy, { eventId, enabled: true });
  // Seed a deliverable link directly, without running the email transport.
  const issue = (operationId: string, expiresAt?: number) =>
    t.mutation(internal.invites.groupGuestInvitations.issue, {
      eventId,
      personId: owner.personId,
      email: attendee.user.email,
      operationId,
      expiresAt,
    });
  const roster = () =>
    owner.auth.query(api.events.queries.getEventHeader, { eventId });
  const expired = await issue('expired', Date.now() + 60_000);
  vi.setSystemTime(Date.now() + 60_001);
  const active = await issue('active');
  const prior = await roster();
  await expect(
    attendee.auth.mutation(guests.accept, { token: expired.token })
  ).rejects.toThrow('Invitation is unavailable');
  await expect(
    outsider.auth.mutation(guests.accept, { token: active.token })
  ).rejects.toThrow('Invitation is unavailable');
  expect(await roster()).toEqual(prior);
  const admitted = await attendee.auth.mutation(guests.accept, {
    token: active.token,
  });
  expect(admitted).toMatchObject({
    eventId,
    role: 'ATTENDEE',
    rsvpStatus: 'PENDING',
  });
  expect(
    await attendee.auth.query(api.groups.queries.getGroup, { groupId })
  ).toBeNull();
  await expect(
    owner.auth.mutation(organizers.offer, {
      eventId,
      recipientId: attendee.personId,
    })
  ).rejects.toThrow();
  const { postId } = await owner.auth.mutation(api.posts.mutations.createPost, {
    eventId,
    title: 'Private participant discussion',
    content: 'Fixture discussion',
  });
  const readDiscussion = () =>
    attendee.auth.query(api.posts.queries.getPost, { postId });
  expect(await readDiscussion()).toMatchObject({
    title: 'Private participant discussion',
  });

  await owner.auth.mutation(management.revoke, {
    eventId,
    inviteId: active.inviteId,
  });
  const revoked = await roster();
  expect(revoked.event.memberCount).toBe(prior.event.memberCount);
  await expect(readDiscussion()).rejects.toThrow();
  await expect(
    attendee.auth.mutation(guests.accept, { token: active.token })
  ).rejects.toThrow('INVITE_UNAVAILABLE');
  await expect(
    attendee.auth.mutation(events.updateRSVP, { eventId, rsvpStatus: 'YES' })
  ).rejects.toThrow();
  expect(await roster()).toEqual(revoked);
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const fresh = await issue('fresh');
  expect(
    await attendee.auth.mutation(guests.accept, { token: fresh.token })
  ).toMatchObject({ role: 'ATTENDEE', rsvpStatus: 'PENDING' });

  const lifecycle = await owner.auth.query(
    api.events.lifecycleOperations.getLifecycle,
    { eventId }
  );
  await owner.auth.mutation(api.events.lifecycleOperations.setLifecycle, {
    eventId,
    expectedRevision: lifecycle.revision,
    operationId: crypto.randomUUID(),
    action: 'complete',
  });
  const history = api.groupEvents.queries.getEventHistory;
  expect(await attendee.auth.query(history, { eventId })).toMatchObject({
    readOnly: true,
  });
  expect(await outsider.auth.query(history, { eventId })).toBeNull();
  await expect(
    outsider.auth.query(api.posts.queries.getPost, { postId })
  ).rejects.toThrow();
  await owner.auth.mutation(management.revoke, {
    eventId,
    inviteId: fresh.inviteId,
  });
  expect(await attendee.auth.query(history, { eventId })).toMatchObject({
    readOnly: true,
  });
  await expect(readDiscussion()).rejects.toThrow();
});

it('requires an eligible Group participant to accept Organizer authority', async () => {
  const { owner, moderator, outsider } = await people();
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Fixture Organizer Group',
  });
  const { inviteId } = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    {
      groupId,
      inviteePersonId: moderator.personId,
    }
  );
  await moderator.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId,
  });
  const { eventId } = await owner.auth.mutation(events.createEvent, {
    groupId,
    category: 'GROUP',
    title: 'Fixture Organizer Event',
  });
  await moderator.auth.mutation(events.joinDiscoverableEvent, { eventId });
  const edit = { eventId, title: 'Named Organizer edit' };
  await expect(
    moderator.auth.mutation(events.updateEvent, edit)
  ).rejects.toThrow('FORBIDDEN');

  const { offerId } = await owner.auth.mutation(organizers.offer, {
    eventId,
    recipientId: moderator.personId,
  });
  const accept = { eventId, offerId, decision: 'ACCEPTED' as const };
  await expect(
    outsider.auth.mutation(organizers.respond, accept)
  ).rejects.toThrow();
  const header = () =>
    owner.auth.query(api.events.queries.getEventHeader, { eventId });
  expect((await header()).event.title).toBe('Fixture Organizer Event');
  await expect(
    moderator.auth.mutation(events.updateEvent, edit)
  ).rejects.toThrow('FORBIDDEN');
  expect(
    await moderator.auth.mutation(organizers.respond, accept)
  ).toMatchObject({ status: 'ACCEPTED' });
  await moderator.auth.mutation(events.updateEvent, edit);
  expect((await header()).event).toMatchObject({
    title: edit.title,
    creatorId: owner.personId,
  });
});
