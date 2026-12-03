import type { QueryCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { actions } from '../authorization/contracts';
import { assertBounds, liveGrant } from '../authorization/model';

/** Reuse prior authority only for the same authenticated person and resource. */
export async function rememberedConsent(
  ctx: QueryCtx,
  request: Doc<'delegatedConsentRequests'>,
  personId: Id<'persons'>
) {
  const now = Date.now();
  if (
    request.forceConsent ||
    request.forceLogin ||
    request.decision ||
    request.expiresAt <= now ||
    request.instanceId !== process.env.DELEGATED_ISSUER
  )
    return null;
  const app = await ctx.db.get(request.appId);
  if (
    !app ||
    app.status === 'suspended' ||
    (app.status === 'testing' && app.ownerPersonId !== personId)
  )
    return null;
  const requestedActions = actions.filter(action =>
    request.requestedScopes.includes(action)
  );
  const bindings = await ctx.db
    .query('delegatedGrantBindings')
    .withIndex('by_personId_and_active', q =>
      q.eq('personId', personId).eq('active', true)
    )
    .take(100);
  for (const binding of bindings) {
    if (
      binding.appId !== request.appId ||
      binding.instanceId !== request.instanceId
    )
      continue;
    const revoked = await ctx.db
      .query('delegatedRevocations')
      .withIndex('by_grantKey', q => q.eq('grantKey', binding.grantKey))
      .unique();
    if (revoked) continue;
    try {
      const { grant, principal } = await liveGrant(ctx, binding.grantId, now);
      if (
        principal.kind !== 'user' ||
        grant.grantorPersonId !== personId ||
        grant.appId !== request.appId ||
        grant.instanceId !== request.instanceId ||
        requestedActions.some(action => !grant.actions.includes(action)) ||
        (request.requestedScopes.includes('offline_access') &&
          !grant.background)
      )
        continue;
      // Event selection is user input, not part of the authorization request.
      // Only identity-only and explicitly selected-Group flows can resume safely.
      if (request.selectedGroupId) {
        if (
          grant.selector.kind !== 'selected-group' ||
          grant.selector.groupId !== request.selectedGroupId
        )
          continue;
      } else if (
        requestedActions.some(action => !action.startsWith('identity.')) ||
        grant.selector.kind !== 'selected' ||
        grant.selector.eventIds.length
      )
        continue;
      if (grant.actions.length)
        await assertBounds(
          ctx,
          personId,
          principal.kind,
          grant.selector,
          grant.actions
        );
      return { binding, grant };
    } catch {
      // Lost account/resource authority must return to explicit consent.
    }
  }
  return null;
}
