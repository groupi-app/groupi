import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { createTestInstance } from './test_helpers';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

async function groupEventCreatorFixture() {
  vi.useFakeTimers();
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'group-responsible-owner');
  const creator = await createAuthAccount(t, 'group-event-creator');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Group responsibility',
  });
  const invitation = await owner.auth.mutation(
    api.groupInvites.mutations.sendGroupInvite,
    { groupId, inviteePersonId: creator.personId }
  );
  await creator.auth.mutation(api.groupInvites.mutations.acceptGroupInvite, {
    inviteId: invitation.inviteId,
  });
  await owner.auth.mutation(api.groupEvents.mutations.setCreationPolicy, {
    groupId,
    policy: 'MEMBERS',
  });
  const { eventId } = await t.mutation(internal.groupEvents.creation.create, {
    personId: creator.personId,
    userId: creator.user._id,
    groupId,
    event: { title: 'The Group retains this Event' },
  });
  return { t, owner, creator, groupId, eventId };
}

it('lets a Group Event creator delete their account while the Group retains the Event and its attribution', async () => {
  const { owner, creator, groupId, eventId } = await groupEventCreatorFixture();
  expect(
    await creator.auth.query(api.accountResolution.queries.readiness, {})
  ).toEqual({ hasOwnedGroups: false, hasOwnedEvents: false, canDelete: true });
  expect(
    (
      await creator.auth.query(api.accountResolution.queries.listOwned, {
        kind: 'EVENT',
        paginationOpts: { cursor: null, numItems: 10 },
      })
    ).page
  ).toEqual([]);
  expect(
    await owner.auth.query(api.accountResolution.queries.readiness, {})
  ).toEqual({ hasOwnedGroups: true, hasOwnedEvents: false, canDelete: false });
  await expect(
    owner.auth.mutation(api.users.mutations.deleteUserAccount, {
      confirmation: 'group-responsible-owner',
    })
  ).rejects.toThrow('Resolve owned Groups');
  await expect(
    creator.auth.mutation(api.users.mutations.deleteUserAccount, {
      confirmation: 'group-event-creator',
    })
  ).resolves.toEqual({ success: true });
  const header = await owner.auth.query(api.events.queries.getEventHeader, {
    eventId,
  });
  expect(header.event).toMatchObject({
    title: 'The Group retains this Event',
    category: 'GROUP',
    groupId,
    creatorId: creator.personId,
  });
  expect(header.userMembership).toBeNull();
  expect(
    await owner.auth.query(api.groups.queries.getGroup, { groupId })
  ).not.toBeNull();
});

it('retains the other Group Event participant in the cached count after creator account deletion', async () => {
  const { t, owner, creator, eventId } = await groupEventCreatorFixture();
  const ownerAttendance = await owner.auth.mutation(
    api.events.mutations.joinDiscoverableEvent,
    { eventId }
  );
  expect((await t.run(ctx => ctx.db.get(eventId)))?.memberCount).toBe(2);
  await creator.auth.mutation(api.users.mutations.deleteUserAccount, {
    confirmation: 'group-event-creator',
  });
  const attendees = await owner.auth.query(
    api.events.queries.getEventAttendeesData,
    {
      eventId,
    }
  );
  expect(attendees.event.memberships.map(member => member._id)).toEqual([
    ownerAttendance.membershipId,
  ]);
  // Effective read projections recalculate this value, so verify the persisted cache too.
  expect((await t.run(ctx => ctx.db.get(eventId)))?.memberCount).toBe(1);
});

it('keeps Group Events out of transfer candidates and account responsibility deletion', async () => {
  const { owner, creator, eventId } = await groupEventCreatorFixture();
  expect(
    (
      await creator.auth.query(api.accountResolution.queries.recipients, {
        kind: 'EVENT',
        id: eventId,
        paginationOpts: { cursor: null, numItems: 10 },
      })
    ).page
  ).toEqual([]);
  await expect(
    creator.auth.mutation(api.accountResolution.mutations.deleteOwnedEvent, {
      eventId,
    })
  ).rejects.toThrow('Manage Group Events');
  expect(
    (await owner.auth.query(api.events.queries.getEventHeader, { eventId }))
      .event.title
  ).toBe('The Group retains this Event');
});

it('retains every legacy and explicit Independent Event responsibility across filtered pages', async () => {
  const { t, creator } = await groupEventCreatorFixture();
  const legacy = await creator.auth.mutation(api.events.mutations.createEvent, {
    title: 'Legacy independent responsibility',
  });
  const explicit = await creator.auth.mutation(
    api.events.mutations.createEvent,
    {
      title: 'Explicit independent responsibility',
    }
  );
  await t.run(ctx =>
    ctx.db.patch(explicit.eventId, { category: 'INDEPENDENT' })
  );
  const titles = [];
  let cursor: string | null = null;
  let done = false;
  while (!done) {
    const page = await creator.auth.query(
      api.accountResolution.queries.listOwned,
      {
        kind: 'EVENT',
        paginationOpts: { cursor, numItems: 1 },
      }
    );
    titles.push(...page.page.map(item => item.title));
    cursor = page.continueCursor;
    done = page.isDone;
  }
  expect(titles).toEqual([
    'Legacy independent responsibility',
    'Explicit independent responsibility',
  ]);
  for (const eventId of [legacy.eventId, explicit.eventId]) {
    expect(
      (await creator.auth.query(api.accountResolution.queries.readiness, {}))
        .hasOwnedEvents
    ).toBe(true);
    await expect(
      creator.auth.mutation(api.users.mutations.deleteUserAccount, {
        confirmation: 'group-event-creator',
      })
    ).rejects.toThrow('Resolve owned Events');
    await creator.auth.mutation(
      api.accountResolution.mutations.deleteOwnedEvent,
      {
        eventId,
      }
    );
  }
  expect(
    await creator.auth.query(api.accountResolution.queries.readiness, {})
  ).toEqual({ hasOwnedGroups: false, hasOwnedEvents: false, canDelete: true });
});

describe('Authenticated account responsibility resolution', () => {
  it('rejects unresolved current Event ownership even without an Organizer membership', async () => {
    const t = createTestInstance();
    registerBetterAuth(t);
    const owner = await createAuthAccount(t, 'responsible-owner');
    await t.run(ctx =>
      ctx.db.insert('events', {
        title: 'Still responsible',
        creatorId: owner.personId,
        potentialDateTimes: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        timezone: 'UTC',
      })
    );
    await expect(
      owner.auth.mutation(api.users.mutations.deleteUserAccount, {
        confirmation: 'responsible-owner',
      })
    ).rejects.toThrow('Resolve owned Events');
    expect(
      await owner.auth.query(api.users.queries.getCurrentUserProfile, {})
    ).not.toBeNull();
  });
});

it('enumerates every responsibility by paginated owner principal and rechecks ownership acquired after listing', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'paged-owner');
  const other = await createAuthAccount(t, 'paged-other');
  for (const name of ['First', 'Second', 'Third'])
    await owner.auth.mutation(api.groups.mutations.createGroup, { name });
  const event = await owner.auth.mutation(api.events.mutations.createEvent, {
    title: 'Owned Event',
    chosenDateTime: '2027-01-01T12:00:00Z',
  });
  const first = await owner.auth.query(
    api.accountResolution.queries.listOwned,
    { kind: 'GROUP', paginationOpts: { cursor: null, numItems: 2 } }
  );
  expect(first.page.map(item => item.title)).toEqual(['First', 'Second']);
  expect(first.isDone).toBe(false);
  const last = await owner.auth.query(api.accountResolution.queries.listOwned, {
    kind: 'GROUP',
    paginationOpts: { cursor: first.continueCursor, numItems: 2 },
  });
  expect(last.page.map(item => item.title)).toEqual(['Third']);
  expect(last.isDone).toBe(true);
  expect(
    (
      await other.auth.query(api.accountResolution.queries.listOwned, {
        kind: 'EVENT',
        paginationOpts: { cursor: null, numItems: 2 },
      })
    ).page
  ).toEqual([]);
  for (const item of [...first.page, ...last.page])
    await owner.auth.mutation(api.groups.mutations.deleteGroup, {
      groupId: item.id as (typeof first.page)[0]['id'],
    });
  await owner.auth.mutation(api.accountResolution.mutations.deleteOwnedEvent, {
    eventId: event.eventId,
  });
  expect(
    await owner.auth.query(api.accountResolution.queries.readiness, {})
  ).toEqual({ hasOwnedGroups: false, hasOwnedEvents: false, canDelete: true });
  await owner.auth.mutation(api.events.mutations.createEvent, {
    title: 'New responsibility',
    chosenDateTime: '2027-01-01T12:00:00Z',
  });
  await expect(
    owner.auth.mutation(api.users.mutations.deleteUserAccount, {
      confirmation: 'paged-owner',
    })
  ).rejects.toThrow('Resolve owned Events');
});

it('admin deletion applies the current creator guard and retains orphan-profile cleanup', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const admin = await createAuthAccount(t, 'resolution-admin');
  const owner = await createAuthAccount(t, 'resolution-target');
  const orphan = await t.run(ctx =>
    ctx.db.insert('persons', { userId: 'already-missing-auth' })
  );
  const { components } = await import('../_generated/api');
  await t.mutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'user',
      where: [{ field: '_id', value: admin.user._id }],
      update: { role: 'admin' },
    },
  });
  const event = await owner.auth.mutation(api.events.mutations.createEvent, {
    title: 'No admin succession',
    chosenDateTime: '2027-01-01T12:00:00Z',
  });
  await expect(
    admin.auth.mutation(api.admin.mutations.deletePerson, {
      personId: owner.personId,
    })
  ).rejects.toThrow('Resolve owned Events');
  expect(
    await owner.auth.query(api.users.queries.getCurrentUserProfile, {})
  ).not.toBeNull();
  await expect(
    owner.auth.mutation(api.admin.mutations.deletePerson, { personId: orphan })
  ).rejects.toThrow('Admin privileges required');
  const orphanKey = await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: 'apikey',
      data: {
        userId: 'already-missing-auth',
        key: 'orphaned-key',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    },
  });
  await expect(
    admin.auth.mutation(api.admin.mutations.deletePerson, { personId: orphan })
  ).resolves.toEqual({ success: true, deletedUserId: 'already-missing-auth' });
  expect(
    await t.query(components.betterAuth.adapter.findOne, {
      model: 'apikey',
      where: [{ field: '_id', value: orphanKey._id }],
    })
  ).toBeNull();
  await owner.auth.mutation(api.accountResolution.mutations.deleteOwnedEvent, {
    eventId: event.eventId,
  });
  await expect(
    admin.auth.mutation(api.admin.mutations.deletePerson, {
      personId: owner.personId,
    })
  ).resolves.toEqual({ success: true, deletedUserId: owner.user._id });
  await expect(
    owner.auth.mutation(api.users.mutations.completeOnboarding, {
      username: 'stale-target',
    })
  ).rejects.toThrow('Authentication required');
});

it('removes deleted-account private preferences without touching another account', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'private-resolution-owner');
  const other = await createAuthAccount(t, 'private-resolution-other');
  const ids = await t.run(async ctx => {
    const insert = (personId: typeof owner.personId) =>
      ctx.db.insert('themePreferences', {
        personId,
        selectedThemeType: 'base',
        selectedThemeId: 'groupi-light',
        useSystemPreference: true,
        systemLightThemeId: 'groupi-light',
        systemDarkThemeId: 'groupi-dark',
        updatedAt: Date.now(),
      });
    return [await insert(owner.personId), await insert(other.personId)];
  });
  await owner.auth.mutation(api.users.mutations.deleteUserAccount, {
    confirmation: 'private-resolution-owner',
  });
  // Approved persistence cleanup seam: private preferences cannot outlive their identity.
  expect(await t.run(ctx => ctx.db.get(ids[0]))).toBeNull();
  expect(await t.run(ctx => ctx.db.get(ids[1]))).not.toBeNull();
});

it('pages current Events and live eligible transfer members without exposing foreign ownership', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'candidate-owner');
  const member = await createAuthAccount(t, 'candidate-member');
  const blocked = await createAuthAccount(t, 'candidate-blocked');
  const ids = [];
  for (const title of ['One', 'Two', 'Three'])
    ids.push(
      (
        await owner.auth.mutation(api.events.mutations.createEvent, {
          title,
          chosenDateTime: '2027-01-01T12:00:00Z',
        })
      ).eventId
    );
  const first = await owner.auth.query(
    api.accountResolution.queries.listOwned,
    { kind: 'EVENT', paginationOpts: { cursor: null, numItems: 2 } }
  );
  expect(first.page.map(item => item.title)).toEqual(['One', 'Two']);
  expect(first.isDone).toBe(false);
  const last = await owner.auth.query(api.accountResolution.queries.listOwned, {
    kind: 'EVENT',
    paginationOpts: { cursor: first.continueCursor, numItems: 2 },
  });
  expect(last.page.map(item => item.title)).toEqual(['Three']);
  expect(last.isDone).toBe(true);
  await t.run(async ctx => {
    for (const person of [member, blocked])
      await ctx.db.insert('memberships', {
        eventId: ids[0],
        personId: person.personId,
        role: 'ATTENDEE',
        rsvpStatus: 'YES',
      });
    await ctx.db.insert('userBlocks', {
      blockerId: owner.personId,
      blockedId: blocked.personId,
      createdAt: Date.now(),
    });
  });
  const candidates = await owner.auth.query(
    api.accountResolution.queries.recipients,
    {
      kind: 'EVENT',
      id: ids[0],
      paginationOpts: { cursor: null, numItems: 20 },
    }
  );
  expect(candidates.page).toEqual([
    { personId: member.personId, label: 'candidate-member' },
  ]);
  expect(
    (
      await member.auth.query(api.accountResolution.queries.recipients, {
        kind: 'EVENT',
        id: ids[0],
        paginationOpts: { cursor: null, numItems: 20 },
      })
    ).page
  ).toEqual([]);
  await expect(
    t.query(api.accountResolution.queries.listOwned, {
      kind: 'EVENT',
      paginationOpts: { cursor: null, numItems: 20 },
    })
  ).rejects.toThrow('Authentication required');
});

it('rejects unbounded responsibility and recipient pages at the authenticated Convex boundary', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'bounded-owner');
  await expect(
    owner.auth.query(api.accountResolution.queries.listOwned, {
      kind: 'EVENT',
      paginationOpts: { cursor: null, numItems: 101 },
    })
  ).rejects.toThrow('Page size');
});

it('explicit Event responsibility deletion removes its image as well as resource records', async () => {
  const t = createTestInstance();
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'image-owner');
  const event = await owner.auth.mutation(api.events.mutations.createEvent, {
    title: 'Image cleanup',
    chosenDateTime: '2027-01-01T12:00:00Z',
  });
  const imageId = await t.run(async ctx => {
    const image = await ctx.storage.store(
      new Blob(['test image'], { type: 'image/png' })
    );
    await ctx.db.patch(event.eventId, { imageStorageId: image });
    return image;
  });
  await owner.auth.mutation(api.accountResolution.mutations.deleteOwnedEvent, {
    eventId: event.eventId,
  });
  expect(await t.run(ctx => ctx.storage.getUrl(imageId))).toBeNull();
});
