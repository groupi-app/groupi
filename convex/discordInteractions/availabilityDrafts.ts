import {
  classifyEventLifecycle,
  isDateOptionPassed,
} from '@groupi/shared/utils';
import { v, type Infer } from 'convex/values';
import { internal } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import { internalMutation, type MutationCtx } from '../_generated/server';
import { readOwnResponse } from '../availability/reads';
import { submitAvailabilityForPerson } from '../availability/writes';
import { isEventExcludedForPerson } from '../groups/exclusions';
import { resolveDiscordPerson } from './identity';

const availabilityPageSize = 4;
const draftLifetime = 20 * 60 * 1000;
const answer = v.union(v.literal('YES'), v.literal('MAYBE'), v.literal('NO'));
type Draft = Doc<'discordAvailabilityDrafts'>;

const editorResult = v.union(
  v.object({ kind: v.literal('unavailable') }),
  v.object({
    kind: v.literal('closed'),
    startsAt: v.number(),
    endsAt: v.optional(v.number()),
    rsvpEventId: v.optional(v.id('events')),
  }),
  v.object({ kind: v.literal('empty') }),
  v.object({ kind: v.literal('stale') }),
  v.object({ kind: v.literal('saved') }),
  v.object({
    kind: v.literal('editor'),
    title: v.string(),
    draftId: v.id('discordAvailabilityDrafts'),
    revision: v.number(),
    page: v.number(),
    pageCount: v.number(),
    proposals: v.array(
      v.object({
        index: v.number(),
        startsAt: v.number(),
        endsAt: v.optional(v.number()),
        status: v.union(answer, v.literal('PENDING')),
      })
    ),
  })
);

async function eventAccess(
  ctx: MutationCtx,
  discordUserId: string,
  eventId: Id<'events'>
) {
  const person = await resolveDiscordPerson(ctx, discordUserId);
  if (!person) return null;
  const [event, membership, excluded] = await Promise.all([
    ctx.db.get(eventId),
    ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', person._id).eq('eventId', eventId)
      )
      .first(),
    isEventExcludedForPerson(ctx, eventId, person._id),
  ]);
  return event && membership && !excluded ? { event, membership } : null;
}

function closedEvent(event: Doc<'events'>, startsAt: number) {
  return {
    kind: 'closed',
    startsAt,
    endsAt: event.chosenEndDateTime,
    rsvpEventId:
      classifyEventLifecycle(event, Date.now()) === 'UPCOMING'
        ? event._id
        : undefined,
  } as const;
}

async function editableDates(ctx: MutationCtx, eventId: Id<'events'>) {
  const now = Date.now();
  const dates = await ctx.db
    .query('potentialDateTimes')
    .withIndex('by_event', q => q.eq('eventId', eventId))
    .collect();
  return dates
    .filter(date => !isDateOptionPassed(date, now))
    .sort((a, b) => a.dateTime - b.dateTime);
}

function sameProposals(
  proposals: Draft['proposals'],
  dates: Doc<'potentialDateTimes'>[]
) {
  return (
    dates.length === proposals.length &&
    dates.every((date, index) => {
      const proposal = proposals[index];
      return (
        date._id === proposal.id &&
        date.dateTime === proposal.startsAt &&
        date.endDateTime === proposal.endsAt
      );
    })
  );
}

function view(draft: Draft, title: string): Infer<typeof editorResult> {
  if (draft.saved) return { kind: 'saved' } as const;
  const offset = draft.page * availabilityPageSize;
  return {
    kind: 'editor',
    title,
    draftId: draft._id,
    revision: draft.revision,
    page: draft.page,
    pageCount: Math.ceil(draft.proposals.length / availabilityPageSize),
    proposals: draft.proposals
      .slice(offset, offset + availabilityPageSize)
      .map((proposal, index) => ({
        index: offset + index,
        startsAt: proposal.startsAt,
        endsAt: proposal.endsAt,
        status: proposal.edit ?? proposal.status,
      })),
  } as const;
}

export const open = internalMutation({
  args: {
    discordUserId: v.string(),
    eventId: v.string(),
    interactionId: v.string(),
  },
  returns: editorResult,
  handler: async (
    ctx,
    { discordUserId, eventId: rawEventId, interactionId }
  ): Promise<Infer<typeof editorResult>> => {
    const eventId = ctx.db.normalizeId('events', rawEventId);
    const access = eventId && (await eventAccess(ctx, discordUserId, eventId));
    if (!access) return { kind: 'unavailable' } as const;
    if (access.event.chosenDateTime != null)
      return closedEvent(access.event, access.event.chosenDateTime);

    const dates = await editableDates(ctx, access.event._id);
    const existing = await ctx.db
      .query('discordAvailabilityDrafts')
      .withIndex('by_opened_by', q => q.eq('openedBy', interactionId))
      .unique();
    if (existing) {
      if (
        existing.discordUserId !== discordUserId ||
        existing.membershipId !== access.membership._id ||
        existing.eventId !== eventId ||
        existing.expiresAt <= Date.now() ||
        (!existing.saved && !sameProposals(existing.proposals, dates))
      )
        return { kind: 'stale' } as const;
      return view(existing, access.event.title);
    }

    if (!dates.length) return { kind: 'empty' } as const;

    const proposals = await Promise.all(
      dates.map(async date => {
        const saved = await readOwnResponse(
          ctx,
          access.membership._id,
          date._id
        );
        return {
          id: date._id,
          startsAt: date.dateTime,
          endsAt: date.endDateTime,
          status: saved?.status ?? ('PENDING' as const),
        };
      })
    );
    const expiresAt = Date.now() + draftLifetime;
    const draftId = await ctx.db.insert('discordAvailabilityDrafts', {
      eventId: access.event._id,
      membershipId: access.membership._id,
      discordUserId,
      openedBy: interactionId,
      expiresAt,
      revision: 0,
      page: 0,
      saved: false,
      proposals,
    });
    await ctx.scheduler.runAt(
      expiresAt,
      internal.discordInteractions.availabilityDrafts.expire,
      { draftId }
    );
    const draft = await ctx.db.get(draftId);
    return draft ? view(draft, access.event.title) : { kind: 'stale' };
  },
});

export const expire = internalMutation({
  args: { draftId: v.id('discordAvailabilityDrafts') },
  returns: v.null(),
  handler: async (ctx, { draftId }) => {
    const draft = await ctx.db.get(draftId);
    if (draft && draft.expiresAt <= Date.now()) await ctx.db.delete(draftId);
    return null;
  },
});

export const advance = internalMutation({
  args: {
    discordUserId: v.string(),
    interactionId: v.string(),
    draftId: v.string(),
    revision: v.number(),
    operation: v.union(
      v.object({ kind: v.literal('choose'), index: v.number(), answer }),
      v.object({ kind: v.literal('page'), page: v.number() }),
      v.object({ kind: v.literal('save') })
    ),
  },
  returns: editorResult,
  handler: async (
    ctx,
    { discordUserId, interactionId, draftId, revision, operation }
  ): Promise<Infer<typeof editorResult>> => {
    const id = ctx.db.normalizeId('discordAvailabilityDrafts', draftId);
    const draft = id && (await ctx.db.get(id));
    if (!draft || draft.expiresAt <= Date.now()) return { kind: 'stale' };
    if (draft.discordUserId !== discordUserId) return { kind: 'unavailable' };

    const access = await eventAccess(ctx, discordUserId, draft.eventId);
    if (!access || access.membership._id !== draft.membershipId)
      return { kind: 'unavailable' };
    if (access.event.chosenDateTime != null)
      return closedEvent(access.event, access.event.chosenDateTime);
    if (draft.saved)
      return draft.lastInteractionId === interactionId
        ? { kind: 'saved' }
        : { kind: 'stale' };
    const dates = await editableDates(ctx, draft.eventId);
    if (!sameProposals(draft.proposals, dates)) return { kind: 'stale' };
    if (draft.lastInteractionId === interactionId)
      return view(draft, access.event.title);
    if (draft.revision !== revision) return { kind: 'stale' };

    const next = {
      ...draft,
      revision: revision + 1,
      lastInteractionId: interactionId,
    };
    if (operation.kind === 'choose') {
      const pageStart = draft.page * availabilityPageSize;
      const proposal = draft.proposals[operation.index];
      if (
        !proposal ||
        operation.index < pageStart ||
        operation.index >= pageStart + availabilityPageSize
      )
        return { kind: 'stale' };
      next.proposals = draft.proposals.map((entry, index) =>
        index === operation.index
          ? {
              ...entry,
              edit:
                entry.status === operation.answer
                  ? undefined
                  : operation.answer,
            }
          : entry
      );
    } else if (operation.kind === 'page') {
      if (
        operation.page < 0 ||
        operation.page >=
          Math.ceil(draft.proposals.length / availabilityPageSize)
      )
        return { kind: 'stale' };
      next.page = operation.page;
    } else {
      const responses = [];
      for (const proposal of draft.proposals) {
        if (!proposal.edit) continue;
        const previous = await readOwnResponse(
          ctx,
          draft.membershipId,
          proposal.id
        );
        if ((previous?.status ?? 'PENDING') !== proposal.status)
          return { kind: 'stale' };
        responses.push({
          potentialDateTimeId: proposal.id,
          status: proposal.edit,
          note: previous?.note,
        });
      }
      if (responses.length)
        await submitAvailabilityForPerson(ctx, access.membership.personId, {
          eventId: draft.eventId,
          responses,
        });
      next.saved = true;
    }
    await ctx.db.patch(draft._id, {
      revision: next.revision,
      lastInteractionId: next.lastInteractionId,
      page: next.page,
      proposals: next.proposals,
      saved: next.saved,
    });
    return view(next, access.event.title);
  },
});
