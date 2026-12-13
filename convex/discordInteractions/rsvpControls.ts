import type { Id } from '../_generated/dataModel';

export const discordRsvpLabels = {
  YES: 'Yes',
  MAYBE: 'Maybe',
  NO: 'No',
} as const;

export function parseDiscordRsvpAnswer(value: unknown) {
  if (value === 'YES' || value === 'MAYBE' || value === 'NO') return value;
  return null;
}

const rsvpPrefix = 'groupi:event:rsvp:';
export function discordRsvpActionRow(eventId: Id<'events'>) {
  return {
    type: 1,
    components: Object.entries(discordRsvpLabels).map(([answer, label]) => ({
      type: 2,
      style: 2,
      label,
      custom_id: `${rsvpPrefix}${eventId}:${answer}`,
    })),
  };
}

export function parseDiscordRsvpButton(customId: string | undefined) {
  if (!customId?.startsWith(rsvpPrefix)) return null;
  const [event, answer, extra] = customId.slice(rsvpPrefix.length).split(':');
  if (!event || extra !== undefined) return null;
  return { event, answer };
}
