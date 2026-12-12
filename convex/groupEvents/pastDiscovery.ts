import type { Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { getEventMembershipForPerson } from '../auth';
import { canReadGroupEventHistory } from './access';

/** Historical receipts are dashboard data and never confer active participation. */
export async function dashboardMembershipsForPerson(
  ctx: QueryCtx,
  personId: Id<'persons'>
) {
  const live = await ctx.db
    .query('memberships')
    .withIndex('by_person', q => q.eq('personId', personId))
    .collect();
  const result = [];
  const retainedLive = [];
  const eventIds = new Set<Id<'events'>>();
  for (const membership of live) {
    const current = await getEventMembershipForPerson(
      ctx,
      membership.eventId,
      personId
    );
    const event = current ? null : await ctx.db.get(membership.eventId);
    if (
      !current &&
      (!event || !(await canReadGroupEventHistory(ctx, event, personId)))
    )
      continue;
    if (current) {
      result.push({ ...membership, historyOnly: false });
      eventIds.add(membership.eventId);
    } else retainedLive.push({ ...membership, historyOnly: true });
  }
  const archived = await ctx.db
    .query('groupEventParticipationHistory')
    .withIndex('by_personId_and_disposition', q =>
      q.eq('personId', personId).eq('disposition', 'COMPLETED')
    )
    .order('desc')
    .collect();
  for (const history of archived) {
    if (eventIds.has(history.eventId)) continue;
    const event = await ctx.db.get(history.eventId);
    if (
      !event ||
      event.groupId !== history.groupId ||
      !(await canReadGroupEventHistory(ctx, event, personId))
    )
      continue;
    result.push({
      _id: history.membershipId,
      _creationTime: history.joinedAt,
      eventId: history.eventId,
      personId,
      role: history.role,
      rsvpStatus: history.rsvpStatus,
      ...(history.rsvpNote ? { rsvpNote: history.rsvpNote } : {}),
      historyOnly: true,
    });
    eventIds.add(history.eventId);
  }
  for (const membership of retainedLive) {
    if (eventIds.has(membership.eventId)) continue;
    result.push(membership);
    eventIds.add(membership.eventId);
  }
  return result;
}
