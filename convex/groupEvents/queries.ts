import { v } from 'convex/values';
import { query } from '../_generated/server';
import { getCurrentPerson } from '../auth';
import { creationContext } from './contracts';
import { getCreationContextForPerson } from './model';
import { logisticsEventValidator } from '../events/admissionContracts';
import { projectEventLogistics } from '../events/admission';
import { canReadGroupEventHistory } from './access';

export const getCreationContext = query({
  args: { groupId: v.id('groups') },
  returns: v.union(creationContext, v.null()),
  handler: async (ctx, { groupId }) => {
    const person = await getCurrentPerson(ctx);
    return person
      ? getCreationContextForPerson(ctx, groupId, person._id)
      : null;
  },
});

import {
  groupEventAccessForPerson,
  hasCurrentGroupEventParticipation,
} from './access';

export const getEventContext = query({
  args: { eventId: v.id('events') },
  returns: v.union(
    v.object({
      groupId: v.id('groups'),
      groupName: v.string(),
      canOpenGroup: v.boolean(),
      eligible: v.boolean(),
      isManager: v.boolean(),
      effectiveRole: v.union(
        v.literal('ORGANIZER'),
        v.literal('MODERATOR'),
        v.literal('ATTENDEE'),
        v.null()
      ),
      namedRole: v.union(
        v.literal('ORGANIZER'),
        v.literal('MODERATOR'),
        v.literal('ATTENDEE'),
        v.null()
      ),
      membershipId: v.union(v.id('memberships'), v.null()),
    }),
    v.null()
  ),
  handler: async (ctx, { eventId }) => {
    const person = await getCurrentPerson(ctx);
    const event = await ctx.db.get(eventId);
    if (!person || !event || event.category !== 'GROUP' || !event.groupId)
      return null;
    const access = await groupEventAccessForPerson(ctx, event, person._id);
    if (!access?.eligible || !access.group) return null;
    const candidate = await ctx.db
      .query('memberships')
      .withIndex('by_person_event', q =>
        q.eq('personId', person._id).eq('eventId', eventId)
      )
      .unique();
    const membership =
      candidate &&
      (await hasCurrentGroupEventParticipation(ctx, event, candidate))
        ? candidate
        : null;
    return {
      groupId: event.groupId,
      groupName: access.group.name,
      canOpenGroup: Boolean(access.groupMembership),
      eligible: access.eligible,
      isManager: access.isManager,
      effectiveRole: access.isManager
        ? ('ORGANIZER' as const)
        : (membership?.role ?? null),
      namedRole: membership?.role ?? null,
      membershipId: membership?._id ?? null,
    };
  },
});

export const getEventHistory = query({
  args: { eventId: v.id('events') },
  returns: v.union(
    v.object({
      event: logisticsEventValidator,
      readOnly: v.literal(true),
      formerGroupName: v.optional(v.string()),
    }),
    v.null()
  ),
  handler: async (ctx, { eventId }) => {
    const person = await getCurrentPerson(ctx);
    const event = await ctx.db.get(eventId);
    if (
      !person ||
      !event ||
      !(await canReadGroupEventHistory(ctx, event, person._id))
    )
      return null;
    return {
      event: (await projectEventLogistics(ctx, event)).event,
      readOnly: true as const,
      ...(event.formerGroupName
        ? { formerGroupName: event.formerGroupName }
        : {}),
    };
  },
});
