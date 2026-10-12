import { ConvexError } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import { getEventMembershipForPerson } from '../auth';
import { getAddonHandler } from './registry';
import { dispatchSingleAddonLifecycle } from './lifecycle';

function forbidden(message: string): never {
  throw new ConvexError({ code: 'FORBIDDEN', message });
}

function requireOwnedReservedKey(key: string, personId: Id<'persons'>) {
  for (const prefix of ['response:', 'claims:']) {
    if (key.startsWith(prefix)) {
      if (key.slice(prefix.length) !== personId) {
        forbidden('Reserved add-on data key must belong to the current user');
      }
      return true;
    }
  }
  return false;
}

async function requireDataMembership(
  ctx: MutationCtx,
  eventId: Id<'events'>,
  personId: Id<'persons'>
) {
  const membership = await getEventMembershipForPerson(ctx, eventId, personId);
  if (!membership) {
    forbidden('Event membership required: you are not a member of this event');
  }
  return membership;
}

/** Shared native/REST write policy; callers supply an authenticated actor. */
export async function setAddonDataForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  args: { eventId: Id<'events'>; addonType: string; key: string; data: unknown }
) {
  const { eventId, addonType, key, data } = args;
  const membership = await requireDataMembership(ctx, eventId, personId);
  const ownedReservedKey = requireOwnedReservedKey(key, personId);
  if (!getAddonHandler(addonType)) {
    throw new Error(`Unknown add-on type: ${addonType}`);
  }
  const config = await ctx.db
    .query('eventAddonConfigs')
    .withIndex('by_event_addon', q =>
      q.eq('eventId', eventId).eq('addonType', addonType)
    )
    .first();
  if (!config?.enabled) {
    throw new Error(`Add-on ${addonType} is not enabled for this event`);
  }
  const size = JSON.stringify(data).length;
  if (size > 64 * 1024) {
    throw new Error(
      `Data payload too large (${size} bytes). Maximum is ${64 * 1024} bytes.`
    );
  }
  const existing = await ctx.db
    .query('addonData')
    .withIndex('by_event_addon_key', q =>
      q.eq('eventId', eventId).eq('addonType', addonType).eq('key', key)
    )
    .first();
  const now = Date.now();
  let id: Id<'addonData'>;
  if (existing) {
    if (
      existing.createdBy !== personId &&
      !ownedReservedKey &&
      membership.role === 'ATTENDEE'
    ) {
      forbidden('Only the creator or a moderator can update this entry');
    }
    await ctx.db.patch(existing._id, {
      data,
      ...(ownedReservedKey && { createdBy: personId }),
      updatedAt: now,
    });
    id = existing._id;
  } else {
    id = await ctx.db.insert('addonData', {
      eventId,
      addonType,
      key,
      data,
      createdBy: personId,
      createdAt: now,
      updatedAt: now,
    });
  }
  await dispatchSingleAddonLifecycle(
    ctx,
    eventId,
    addonType,
    'onDataSubmitted',
    undefined,
    undefined,
    { key, data, submitterId: personId },
    personId
  );
  return {
    id,
    key,
    data,
    createdBy:
      existing && !ownedReservedKey ? (existing.createdBy ?? null) : personId,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    created: !existing,
  };
}

export async function deleteAddonDataForPerson(
  ctx: MutationCtx,
  personId: Id<'persons'>,
  {
    eventId,
    addonType,
    key,
  }: { eventId: Id<'events'>; addonType: string; key: string }
) {
  const membership = await requireDataMembership(ctx, eventId, personId);
  const ownedReservedKey = requireOwnedReservedKey(key, personId);
  const entry = await ctx.db
    .query('addonData')
    .withIndex('by_event_addon_key', q =>
      q.eq('eventId', eventId).eq('addonType', addonType).eq('key', key)
    )
    .first();
  if (!entry) return { success: true };
  if (
    entry.createdBy !== personId &&
    !ownedReservedKey &&
    membership.role === 'ATTENDEE'
  ) {
    forbidden('Only the creator or a moderator can delete this entry');
  }
  await ctx.db.delete(entry._id);
  return { success: true };
}
