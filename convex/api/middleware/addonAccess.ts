import { HTTPException } from 'hono/http-exception';
import type { ActionCtx } from '../../_generated/server';
import { internal } from '../../_generated/api';

/** Transport preflight. Domain reads and writes recheck authority in their transaction. */
export async function requireAddonAccess(
  ctx: ActionCtx,
  eventId: string,
  personId: string,
  permission: 'canRead' | 'canConfigure' | 'canParticipate'
) {
  const access = await ctx.runQuery(internal.addons.rest.getAccess, {
    eventId,
    personId,
  });
  if (!access[permission])
    throw new HTTPException(403, {
      message: 'Current Event authority is required for this add-on action.',
    });
}
