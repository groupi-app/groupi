import { components } from '../_generated/api';
import type { MutationCtx, QueryCtx } from '../_generated/server';

/** Resolve only a current Better Auth Discord credential. Ambiguous accounts fail closed. */
export async function resolveDiscordPerson(
  ctx: QueryCtx | MutationCtx,
  discordUserId: string
) {
  const { page, isDone } = await ctx.runQuery(
    components.betterAuth.adapter.findMany,
    {
      model: 'account',
      where: [
        { field: 'accountId', value: discordUserId },
        { field: 'providerId', value: 'discord' },
      ],
      paginationOpts: { cursor: null, numItems: 2 },
    }
  );
  const account = page[0];
  if (!isDone || page.length !== 1 || !account || !('userId' in account))
    return null;
  const userId = account.userId;
  if (typeof userId !== 'string') return null;
  return ctx.db
    .query('persons')
    .withIndex('by_user_id', q => q.eq('userId', userId))
    .unique();
}
