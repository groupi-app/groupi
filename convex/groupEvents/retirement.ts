import { v } from 'convex/values';
import { internalMutation } from '../_generated/server';
import type { MutationCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { internal } from '../_generated/api';
import { removeDeletedGroupHistoryForEvent } from './deletionHistory';
import { dispatchAddonLifecycle } from '../addons/lifecycle';
import { isEventComplete } from '../events/lifecycle';

const registrationBatchSize = 10;
const availabilityBatchSize = 25;

export const run = internalMutation({
  args: { departureId: v.id('groupMembershipDepartures') },
  returns: v.null(),
  handler: async (ctx, { departureId }) => {
    const departure = await ctx.db.get(departureId);
    if (!departure || departure.cleanup === 'COMPLETE') return null;
    const registrations = await ctx.db
      .query('memberships')
      .withIndex('by_groupMembershipId_and_eventId', q =>
        departure.cleanupCursor
          ? q
              .eq('groupMembershipId', departure.groupMembershipId)
              .gt('eventId', departure.cleanupCursor)
          : q.eq('groupMembershipId', departure.groupMembershipId)
      )
      .take(registrationBatchSize + 1);
    const batch = registrations.slice(0, registrationBatchSize);
    for (const membership of batch) {
      if (membership.personId !== departure.personId) continue;
      const event = await ctx.db.get(membership.eventId);
      if (
        event &&
        (event.category !== 'GROUP' || event.groupId !== departure.groupId)
      )
        continue;
      const prior = await ctx.db
        .query('groupEventParticipationHistory')
        .withIndex('by_membershipId', q => q.eq('membershipId', membership._id))
        .unique();
      if (
        event &&
        !prior &&
        ((event.completedAt !== undefined &&
          event.completedAt <= departure.endedAt) ||
          isEventComplete(
            { ...event, completedAt: undefined },
            departure.endedAt
          ))
      )
        continue;
      if (!prior)
        await ctx.db.insert('groupEventParticipationHistory', {
          membershipId: membership._id,
          departureId,
          groupId: departure.groupId,
          groupMembershipId: departure.groupMembershipId,
          eventId: membership.eventId,
          personId: membership.personId,
          role: membership.role,
          rsvpStatus: membership.rsvpStatus,
          joinedAt: membership._creationTime,
          retiredAt: departure.endedAt,
        });
      if (!(await retireMembershipData(ctx, membership))) {
        await ctx.scheduler.runAfter(0, internal.groupEvents.retirement.run, {
          departureId,
        });
        return null;
      }
    }
    const complete = registrations.length <= registrationBatchSize;
    await ctx.db.patch(departureId, {
      cleanup: complete ? 'COMPLETE' : 'PENDING',
      cleanupCursor: complete ? undefined : batch[batch.length - 1].eventId,
      cleanupCompletedAt: complete ? Date.now() : undefined,
    });
    if (!complete)
      await ctx.scheduler.runAfter(0, internal.groupEvents.retirement.run, {
        departureId,
      });
    return null;
  },
});

export async function removeParticipationHistoryForEvent(
  ctx: MutationCtx,
  eventId: Id<'events'>
) {
  await removeDeletedGroupHistoryForEvent(ctx, eventId);
  for await (const record of ctx.db
    .query('groupEventParticipationHistory')
    .withIndex('by_eventId', q => q.eq('eventId', eventId))) {
    for await (const response of ctx.db
      .query('availabilities')
      .withIndex('by_membership', q =>
        q.eq('membershipId', record.membershipId)
      ))
      await ctx.db.delete(response._id);
    await ctx.db.delete(record._id);
  }
  for await (const job of ctx.db
    .query('groupEventGuestRetirements')
    .withIndex('by_eventId', q => q.eq('eventId', eventId)))
    await ctx.db.delete(job._id);
  for await (const invitation of ctx.db
    .query('groupEventGuestInvites')
    .withIndex('by_event', q => q.eq('eventId', eventId)))
    await ctx.db.delete(invitation._id);
}

/** The caller fences and archives the exact registration in the same transaction. */
export async function retireMembershipData(
  ctx: MutationCtx,
  membership: Doc<'memberships'>,
  preserveHistoricalResponses = false
) {
  const relatedRows = await Promise.all([
    preserveHistoricalResponses
      ? Promise.resolve([])
      : ctx.db
          .query('availabilities')
          .withIndex('by_membership', q => q.eq('membershipId', membership._id))
          .take(availabilityBatchSize + 1),
    ctx.db
      .query('addonOptOuts')
      .withIndex('by_person_event_addon', q =>
        q.eq('personId', membership.personId).eq('eventId', membership.eventId)
      )
      .take(availabilityBatchSize + 1),
    ctx.db
      .query('reminderOptOuts')
      .withIndex('by_person_event', q =>
        q.eq('personId', membership.personId).eq('eventId', membership.eventId)
      )
      .take(availabilityBatchSize + 1),
  ]);
  for (const rows of relatedRows)
    for (const row of rows.slice(0, availabilityBatchSize))
      await ctx.db.delete(row._id);
  if (relatedRows.some(rows => rows.length > availabilityBatchSize))
    return false;
  const event = await ctx.db.get(membership.eventId);
  if (event)
    await dispatchAddonLifecycle(ctx, event._id, 'onMemberLeft', {
      personId: membership.personId,
    });
  await ctx.db.delete(membership._id);
  return true;
}
