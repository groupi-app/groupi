import { paginationOptsValidator } from 'convex/server';
import { ConvexError, v } from 'convex/values';
import { query } from '../_generated/server';
import { requireAuth } from '../auth';
import {
  eventAdmissionAccess,
  eventLogisticsForPerson,
} from '../events/admission';
import { eventLogisticsValidator } from '../events/admissionContracts';
import { isEventCurrentCandidate } from '../events/lifecycle';
import { canEnterGroup, membershipFor } from '../groups/policy';
import { canAccessGroupMemberContent } from '../groups/contentAccess';

export const listOwnedGroupEvents = query({
  args: { groupId: v.id('groups'), paginationOpts: paginationOptsValidator },
  returns: v.object({
    page: v.array(eventLogisticsValidator),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, { groupId, paginationOpts }) => {
    const { person } = await requireAuth(ctx);
    const member = await membershipFor(ctx, groupId, person._id);
    if (
      !member ||
      !(await canEnterGroup(ctx, groupId, person._id)) ||
      (member.role === 'MEMBER' &&
        !(await canAccessGroupMemberContent(ctx, groupId, person._id)))
    )
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Group Events are unavailable.',
      });
    const result = await ctx.db
      .query('events')
      .withIndex('by_groupId', q => q.eq('groupId', groupId))
      .order('desc')
      .paginate({
        ...paginationOpts,
        numItems: Math.min(paginationOpts.numItems, 50),
      });
    const page = [];
    const now = Date.now();
    for (const event of result.page) {
      if (
        event.category === 'GROUP' &&
        (await isEventCurrentCandidate(ctx, event, now)) &&
        (await eventAdmissionAccess(ctx, event, person._id)).canRead
      )
        page.push(await eventLogisticsForPerson(ctx, event._id, person._id));
    }
    return {
      page,
      isDone: result.isDone,
      continueCursor: result.continueCursor,
    };
  },
});
