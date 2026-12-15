import { v } from 'convex/values';
import { mutation } from '../_generated/server';
import { requireAuth } from '../auth';
import { creationPolicy } from './contracts';
import { setCreationPolicyForPerson } from './model';

export const setCreationPolicy = mutation({
  args: { groupId: v.id('groups'), policy: creationPolicy },
  returns: v.null(),
  handler: async (ctx, { groupId, policy }) => {
    const { person } = await requireAuth(ctx);
    return setCreationPolicyForPerson(ctx, groupId, person._id, policy);
  },
});
