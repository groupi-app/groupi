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
export function rsvpDateKey(startsAt: number, endsAt: number | undefined) {
  return `${startsAt.toString(36)}-${endsAt?.toString(36) ?? ''}`;
}

export function discordRsvpActionRow(eventId: Id<'events'>, dateKey: string) {
  return {
    type: 1,
    components: Object.entries(discordRsvpLabels).map(([answer, label]) => ({
      type: 2,
      style: 2,
      label,
      custom_id: `${rsvpPrefix}${eventId}:${dateKey}:${answer}`,
    })),
  };
}

export function parseDiscordRsvpButton(customId: string | undefined) {
  if (!customId?.startsWith(rsvpPrefix)) return null;
  const [event, dateOrAnswer, answer, extra] = customId
    .slice(rsvpPrefix.length)
    .split(':');
  if (!event || !dateOrAnswer || extra !== undefined) return null;
  return answer
    ? { event, answer, dateKey: dateOrAnswer }
    : { event, answer: dateOrAnswer, dateKey: '' };
}
