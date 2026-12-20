import { ConvexError } from 'convex/values';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import { requireOwner } from '../groups/model';
import { canEnterGroup, membershipFor, requireManager } from '../groups/policy';
import { canAccessGroupMemberContent } from '../groups/contentAccess';

type ReadCtx = QueryCtx | MutationCtx;

export async function getCreationContextForPerson(
  ctx: ReadCtx,
  groupId: Id<'groups'>,
  personId: Id<'persons'>
) {
  const group = await ctx.db.get(groupId);
  const membership = await membershipFor(ctx, groupId, personId);
  if (!group || !membership || !(await canEnterGroup(ctx, groupId, personId)))
    return null;
  const policy = group.eventCreationPolicy ?? 'MANAGERS';
  const manager = membership.role !== 'MEMBER';
  return {
    policy,
    canCreate:
      manager ||
      (policy === 'MEMBERS' &&
        (await canAccessGroupMemberContent(ctx, groupId, personId))),
    canManagePolicy: membership.role === 'OWNER',
  };
}

export async function setCreationPolicyForPerson(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  personId: Id<'persons'>,
  policy: 'MANAGERS' | 'MEMBERS'
) {
  await requireOwner(ctx, groupId, personId);
  const group = await requireManager(ctx, groupId, personId);
  if (group.eventCreationPolicy !== policy)
    await ctx.db.patch(groupId, {
      eventCreationPolicy: policy,
      updatedAt: Date.now(),
    });
  return null;
}

/** Creation policy and the lifetime stamp are checked in the write transaction. */
export async function requireCreationEligibility(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  personId: Id<'persons'>
) {
  const context = await getCreationContextForPerson(ctx, groupId, personId);
  const membership = await membershipFor(ctx, groupId, personId);
  if (!context?.canCreate || !membership)
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Current Group Event creation permission is required.',
    });
  return membership;
}
