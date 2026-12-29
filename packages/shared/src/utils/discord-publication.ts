export interface DiscordPublicationConfig {
  admissionEnabled?: boolean;
  admissionMode?: 'direct' | 'approval';
  roleIds?: readonly string[];
  publicationMode?: 'limited' | 'full';
}

function truncate(value: string, limit: number) {
  return value.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '');
}

export function buildDiscordPublication(
  event: {
    title: string;
    description?: string | null;
    location?: string | null;
    chosenDateTime?: number | null;
    chosenEndDateTime?: number | null;
    eventUrl: string;
  },
  config: DiscordPublicationConfig
) {
  const approval = config.admissionMode === 'approval';
  const publicationMode =
    config.publicationMode ??
    (approval || config.roleIds?.length ? 'limited' : 'full');
  const full = publicationMode === 'full';
  const action = !config.admissionEnabled
    ? 'View'
    : approval
      ? 'Request to join'
      : 'Join';
  const link = `${action} on Groupi: ${event.eventUrl}`;
  const details = full
    ? truncate(event.description?.trim() ?? '', Math.max(0, 998 - link.length))
    : '';
  return {
    name: truncate(event.title, 100),
    description: details ? `${details}\n\n${link}` : link,
    location: full ? truncate(event.location || 'TBD', 100) : 'See Groupi',
    publicationMode,
    chosenDateTime: event.chosenDateTime ?? null,
    chosenEndDateTime: event.chosenDateTime
      ? (event.chosenEndDateTime ?? event.chosenDateTime + 7200000)
      : null,
  };
}
