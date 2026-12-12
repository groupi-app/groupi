import type { Doc } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { getEffectiveEventMemberships } from '../lib/memberCount';

export function participantPersonKey(key: string) {
  if (key.startsWith('response:') || key.startsWith('claims:'))
    return key.slice(key.indexOf(':') + 1);
  if (/^(vote|toggle):/.test(key)) return key.slice(key.lastIndexOf(':') + 1);
  return null;
}

/** Participant records belong to one registration, including before cleanup. */
export async function getEffectiveAddonEntries(
  ctx: MutationCtx | QueryCtx,
  event: Doc<'events'>,
  entries: Doc<'addonData'>[]
) {
  if (
    event.category !== 'GROUP' ||
    !entries.some(entry => participantPersonKey(entry.key) !== null)
  )
    return entries;
  const participants = new Map(
    (await getEffectiveEventMemberships(ctx, event)).map(member => [
      member.personId,
      member,
    ])
  );
  return entries.filter(entry => {
    const personKey = participantPersonKey(entry.key);
    if (personKey === null) return true;
    const personId = ctx.db.normalizeId('persons', personKey);
    const membership = personId && participants.get(personId);
    if (!membership) return false;
    if (entry.membershipId !== undefined)
      return entry.membershipId === membership._id;
    // Legacy rows have no exact stamp. An earlier response cannot belong to a new join.
    return entry.updatedAt >= membership._creationTime;
  });
}
