export const discordDmTypeLabels = {
  EVENT_REMINDER: 'Event reminders',
  DATE_CHOSEN: 'Date confirmed',
  DATE_CHANGED: 'Date changed',
  DATE_RESET: 'Voting reopened',
  EVENT_EDITED: 'Event details updated',
  NEW_POST: 'New posts',
  NEW_REPLY: 'New replies',
  USER_MENTIONED: 'Mentions',
} as const;

export type DiscordDmType = keyof typeof discordDmTypeLabels;

export function isDiscordDmType(type: string): type is DiscordDmType {
  return Object.prototype.hasOwnProperty.call(discordDmTypeLabels, type);
}

export const discordDmTypes =
  Object.keys(discordDmTypeLabels).filter(isDiscordDmType);
