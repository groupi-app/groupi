import type { Doc } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { getEffectiveEventMemberships } from '../lib/memberCount';

/** Current claim totals exclude retired participation while retaining stored history. */
export async function getEffectiveAddonEntries(
  ctx: MutationCtx | QueryCtx,
  event: Doc<'events'>,
  entries: Doc<'addonData'>[]
) {
  if (
    event.category !== 'GROUP' ||
    !entries.some(entry => entry.key.startsWith('claims:'))
  )
    return entries;
  const participants = new Set(
    (await getEffectiveEventMemberships(ctx, event)).map(
      member => member.personId
    )
  );
  return entries.filter(entry => {
    if (!entry.key.startsWith('claims:')) return true;
    const personId = ctx.db.normalizeId(
      'persons',
      entry.key.slice('claims:'.length)
    );
    return personId !== null && participants.has(personId);
  });
}
