import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../_generated/api';
import { createAuthAccount, registerBetterAuth } from './auth.helpers';
import { createTestInstance } from './test_helpers';

const instances: ReturnType<typeof createTestInstance>[] = [];
const page = { numItems: 20, cursor: null };
const questions = [
  { id: 'diet', label: 'Dietary needs', type: 'SHORT_ANSWER', required: true },
] as const;
const formFields = {
  title: 'Meal preferences',
  description: 'Tell us what you need for dinner',
  questions: [...questions],
  resultsVisibility: 'MANAGERS' as const,
};
const pollFields = {
  title: 'Choose a date',
  mode: 'SINGLE' as const,
  options: [
    { id: 'friday', label: 'Friday' },
    { id: 'saturday', label: 'Saturday' },
  ],
  resultsVisibility: 'MANAGERS' as const,
};
const listFields = {
  title: 'Supplies',
  resultsVisibility: 'MEMBERS' as const,
};

beforeEach(() => vi.useFakeTimers());
afterEach(async () => {
  try {
    for (const t of instances.splice(0))
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
  }
});

async function fixture(scope: 'group' | 'event') {
  const t = createTestInstance();
  instances.push(t);
  registerBetterAuth(t);
  const owner = await createAuthAccount(t, 'feed-owner');
  const member = await createAuthAccount(t, 'feed-member');
  const outsider = await createAuthAccount(t, 'feed-outsider');
  const groupId = await owner.auth.mutation(api.groups.mutations.createGroup, {
    name: 'Book club',
  });
  const { eventId } = await owner.auth.mutation(
    api.events.mutations.createEvent,
    { title: 'Book swap' }
  );
  await t.run(async ctx => {
    await ctx.db.insert('groupMemberships', {
      groupId,
      personId: member.personId,
      role: 'MEMBER',
      joinedAt: Date.now(),
    });
    await ctx.db.insert('memberships', {
      eventId,
      personId: member.personId,
      role: 'ATTENDEE',
      rsvpStatus: 'YES',
    });
  });
  const parent = scope === 'group' ? { groupId } : { eventId };
  const createPost = async (title: string) =>
    scope === 'group'
      ? owner.auth.mutation(api.groupPosts.mutations.createPost, {
          groupId,
          title,
          content: 'Remember to bring a book!',
        })
      : (
          await owner.auth.mutation(api.posts.mutations.createPost, {
            eventId,
            title,
            content: 'Remember to bring a book!',
          })
        ).postId;
  const createPoll = () =>
    scope === 'group'
      ? owner.auth.mutation(api.groupPolls.mutations.createPoll, {
          groupId,
          ...pollFields,
        })
      : owner.auth.mutation(api.eventContent.mutations.createPoll, {
          eventId,
          ...pollFields,
        });
  return {
    t,
    owner,
    member,
    outsider,
    parent,
    groupId,
    eventId,
    createPost,
    createPoll,
    createForm: () =>
      scope === 'group'
        ? owner.auth.mutation(api.groupForms.mutations.createForm, {
            groupId,
            ...formFields,
          })
        : owner.auth.mutation(api.eventContent.mutations.createForm, {
            eventId,
            ...formFields,
          }),
    createList: () =>
      scope === 'group'
        ? owner.auth.mutation(api.groupLists.mutations.createList, {
            groupId,
            ...listFields,
          })
        : owner.auth.mutation(api.eventContent.mutations.createList, {
            eventId,
            ...listFields,
          }),
  };
}

function nextCreationTime() {
  vi.setSystemTime(Date.now() + 1000);
}

for (const scope of ['group', 'event'] as const) {
  describe(`${scope} content feed`, () => {
    it('paginates items across all four types in newest-first order', async () => {
      const f = await fixture(scope);
      const postId = await f.createPost('Bring a book');
      nextCreationTime();
      const pollId = await f.createPoll();
      nextCreationTime();
      const formId = await f.createForm();
      nextCreationTime();
      const listId = await f.createList();

      const first = await f.member.auth.query(api.contentFeed.queries.list, {
        ...f.parent,
        paginationOpts: { numItems: 2, cursor: null },
      });
      const second = await f.member.auth.query(api.contentFeed.queries.list, {
        ...f.parent,
        paginationOpts: { numItems: 3, cursor: first.continueCursor },
      });

      expect(first.isDone).toBe(false);
      expect(second.isDone).toBe(true);
      expect([...first.page, ...second.page]).toMatchObject([
        { kind: 'LIST', id: listId, title: 'Supplies', canPin: false },
        {
          kind: 'FORM',
          id: formId,
          title: 'Meal preferences',
          description: 'Tell us what you need for dinner',
          canPin: false,
        },
        { kind: 'POLL', id: pollId, title: 'Choose a date', canPin: false },
        {
          kind: 'POST',
          id: postId,
          scope: scope === 'group' ? 'GROUP' : 'EVENT',
          post: { title: 'Bring a book' },
          canPin: false,
        },
      ]);
      nextCreationTime();
      const newPost = await f.createPost('New after loading another page');
      const updatedFirst = await f.member.auth.query(
        api.contentFeed.queries.list,
        {
          ...f.parent,
          paginationOpts: {
            numItems: 2,
            cursor: null,
            endCursor: first.continueCursor,
          },
        }
      );
      expect(updatedFirst.page.map(row => row.id)).toEqual([
        newPost,
        listId,
        formId,
      ]);
      expect(second.page.map(row => row.id)).toEqual([pollId, postId]);

      const otherParent =
        scope === 'group' ? { eventId: f.eventId } : { groupId: f.groupId };
      expect(
        await f.member.auth.query(api.contentFeed.queries.list, {
          ...otherParent,
          paginationOpts: page,
        })
      ).toMatchObject({ page: [], isDone: true });
    });

    it('shares three pin slots across legacy post pins and all feed card types', async () => {
      const f = await fixture(scope);
      const postId = await f.createPost('Existing pin');
      const otherPost = await f.createPost('Ordinary post');
      const tools = [
        { kind: 'FORM', id: await f.createForm() },
        { kind: 'POLL', id: await f.createPoll() },
        { kind: 'LIST', id: await f.createList() },
      ] as const;
      const setPin = api.contentFeed.mutations.setPinned;
      await f.owner.auth.mutation(api.posts.mutations.setPinned, {
        postId,
        pinned: true,
        expectedRevision: 0,
      });

      const attempts = await Promise.allSettled(
        tools.map(item =>
          f.owner.auth.mutation(setPin, {
            item,
            pinned: true,
            expectedRevision: 0,
          })
        )
      );

      expect(
        attempts.filter(result => result.status === 'fulfilled')
      ).toHaveLength(2);
      expect(
        attempts.filter(result => result.status === 'rejected')
      ).toHaveLength(1);
      const pins = await f.member.auth.query(
        api.contentFeed.queries.listPinned,
        f.parent
      );
      expect(pins).toHaveLength(3);
      expect(pins[2]).toMatchObject({
        id: postId,
        kind: 'POST',
        pinRevision: 1,
      });
      const timestamps = pins.map(row => row.pinnedAt);
      expect(new Set(timestamps).size).toBe(3);
      expect(timestamps).toEqual(
        [...timestamps].sort((a, b) => (b ?? 0) - (a ?? 0))
      );
      expect(pins.every(row => !row.canPin)).toBe(true);
      await expect(
        f.owner.auth.mutation(api.posts.mutations.setPinned, {
          postId: otherPost,
          pinned: true,
          expectedRevision: 0,
        })
      ).rejects.toThrow(/three/i);

      const unpinned = tools.find(item => item.id === pins[0].id);
      const rejected = tools.find(
        item => !pins.some(row => row.id === item.id)
      );
      if (!unpinned || !rejected)
        throw new Error('Missing pinned and unpinned tools');
      await f.owner.auth.mutation(setPin, {
        item: unpinned,
        pinned: false,
        expectedRevision: 1,
      });
      await expect(
        f.owner.auth.mutation(setPin, {
          item: unpinned,
          pinned: true,
          expectedRevision: 1,
        })
      ).rejects.toThrow(/changed/i);
      await f.owner.auth.mutation(setPin, {
        item: rejected,
        pinned: true,
        expectedRevision: 0,
      });
      const visible = await f.member.auth.query(api.contentFeed.queries.list, {
        ...f.parent,
        paginationOpts: page,
      });
      expect(new Set(visible.page.map(row => row.id))).toEqual(
        new Set([unpinned.id, otherPost])
      );
      expect(
        await f.member.auth.query(api.contentFeed.queries.listPinned, f.parent)
      ).toHaveLength(3);
    });

    it('keeps the feed within membership and reserves pinning for managers', async () => {
      const f = await fixture(scope);
      const formId = await f.createForm();
      const pin = {
        item: { kind: 'FORM', id: formId } as const,
        pinned: true,
        expectedRevision: 0,
      };

      await expect(
        f.t.query(api.contentFeed.queries.list, {
          ...f.parent,
          paginationOpts: page,
        })
      ).rejects.toThrow();
      await expect(
        f.outsider.auth.query(api.contentFeed.queries.list, {
          ...f.parent,
          paginationOpts: page,
        })
      ).rejects.toThrow();
      await expect(
        f.outsider.auth.query(api.contentFeed.queries.listPinned, f.parent)
      ).rejects.toThrow();
      await expect(
        f.member.auth.mutation(api.contentFeed.mutations.setPinned, pin)
      ).rejects.toThrow();
      await expect(
        f.owner.auth.mutation(api.contentFeed.mutations.setPinned, {
          ...pin,
          item: { kind: 'POLL', id: formId },
        })
      ).rejects.toThrow();
      expect(
        await f.owner.auth.query(api.contentFeed.queries.listPinned, f.parent)
      ).toEqual([]);
    });
  });
}

it('hides disabled Group cards and gates incomplete onboarding without removing Event access', async () => {
  const f = await fixture('group');
  const pollId = await f.createPoll();
  const postId = await f.createPost('Book recommendations');
  await f.owner.auth.mutation(api.contentFeed.mutations.setPinned, {
    item: { kind: 'POLL', id: pollId },
    pinned: true,
    expectedRevision: 0,
  });
  await f.owner.auth.mutation(api.groupTools.mutations.configurePollPolicy, {
    groupId: f.groupId,
    enabled: false,
    creation: 'MANAGERS',
  });

  expect(
    await f.member.auth.query(api.contentFeed.queries.listPinned, f.parent)
  ).toEqual([]);
  expect(
    await f.member.auth.query(api.contentFeed.queries.list, {
      ...f.parent,
      paginationOpts: page,
    })
  ).toMatchObject({ page: [{ id: postId, kind: 'POST' }] });

  await f.owner.auth.mutation(
    api.groupQuestionnaires.mutations.configureJoiningQuestionnaire,
    {
      groupId: f.groupId,
      enabled: true,
      requiredCompletion: true,
      questions: [...questions],
    }
  );
  await expect(
    f.member.auth.query(api.contentFeed.queries.list, {
      ...f.parent,
      paginationOpts: page,
    })
  ).rejects.toThrow(/onboarding|complete/i);
  await expect(
    f.member.auth.query(api.contentFeed.queries.listPinned, f.parent)
  ).rejects.toThrow(/onboarding|complete/i);
  expect(
    await f.member.auth.query(api.contentFeed.queries.list, {
      eventId: f.eventId,
      paginationOpts: page,
    })
  ).toMatchObject({ page: [], isDone: true });
});
