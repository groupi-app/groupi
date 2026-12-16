import { ConvexError } from 'convex/values';
import { USERNAME_TAKEN, validateUsername } from '@groupi/shared/utils';
import { components } from '../_generated/api';
import type { MutationCtx, QueryCtx } from '../_generated/server';

export function findUsernameOwner(
  ctx: QueryCtx | MutationCtx,
  username: string
) {
  return ctx.runQuery(components.betterAuth.adapter.findOne, {
    model: 'user',
    where: [{ field: 'username', operator: 'eq', value: username }],
  });
}

export async function claimableUsername(
  ctx: MutationCtx,
  value: string,
  userId: string,
  rest = false
) {
  const result = validateUsername(value);
  if (result.error) {
    throw new ConvexError({
      code: 'VALIDATION_ERROR',
      message: result.error,
    });
  }
  const owner = await findUsernameOwner(ctx, result.username);
  if (owner && owner._id !== userId) {
    throw new ConvexError({
      code: rest ? 'CONFLICT' : 'USERNAME_TAKEN',
      message: rest ? 'Username is already taken.' : USERNAME_TAKEN,
    });
  }
  return result.username;
}
