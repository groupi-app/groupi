import { v } from 'convex/values';
import { internalMutation } from '../_generated/server';
import { internal } from '../_generated/api';
import { departureForMembership } from './departures';
import { groupMembershipBridgesGuest } from './guestBridge';

/** Bounded stamping preserves existing RSVP and never creates Event attendance. */
export const run = internalMutation({
  args: {
    groupId: v.id('groups'),
    personId: v.id('persons'),
    groupMembershipId: v.id('groupMemberships'),
    admissionRevision: v.number(),
    joinedAfterDepartureId: v.optional(v.id('groupMembershipDepartures')),
    joinedAt: v.number(),
    cursor: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const registrations = await ctx.db
      .query('memberships')
      .withIndex('by_person_and_groupGuestInviteId', q =>
        q.eq('personId', args.personId).gt('groupGuestInviteId', undefined)
      )
      .paginate({ numItems: 10, cursor: args.cursor ?? null });
    let stamped = false;
    for (const membership of registrations.page) {
      if (
        await groupMembershipBridgesGuest(ctx, membership, {
          _id: args.groupMembershipId,
          ...args,
        })
      ) {
        await ctx.db.patch(membership._id, {
          groupMembershipId: args.groupMembershipId,
        });
        stamped = true;
      }
    }
    if (stamped) {
      const departure = await departureForMembership(
        ctx,
        args.groupMembershipId
      );
      if (departure) {
        await ctx.db.patch(departure._id, {
          cleanup: 'PENDING',
          cleanupCursor: undefined,
        });
        await ctx.scheduler.runAfter(0, internal.groupEvents.retirement.run, {
          departureId: departure._id,
        });
      }
    }
    if (!registrations.isDone)
      await ctx.scheduler.runAfter(
        0,
        internal.groupEvents.admissionBridge.run,
        { ...args, cursor: registrations.continueCursor }
      );
    return null;
  },
});
