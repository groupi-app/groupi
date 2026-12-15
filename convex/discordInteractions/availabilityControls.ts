import type { Id } from '../_generated/dataModel';

export const discordAvailabilityPrefix = 'groupi:event:availability';

export function discordAvailabilityActionRow(eventId: Id<'events'>) {
  return {
    type: 1,
    components: [
      {
        type: 2,
        style: 2,
        label: 'Edit availability',
        custom_id: `${discordAvailabilityPrefix}:${eventId}`,
      },
    ],
  };
}
