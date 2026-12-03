import { v } from 'convex/values';
import { query } from '../_generated/server';
import { getCurrentPerson } from '../auth';
import { creationContext } from './contracts';
import { getCreationContextForPerson } from './model';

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
