import { createListLink } from './linkState';

export const connectChoice = {
  name: 'Connect your Discord account',
  value: 'groupi:connect',
};

export function privateReply(content: string, components: unknown[] = []) {
  return Response.json({
    type: 4,
    data: { flags: 64, content, allowed_mentions: { parse: [] }, components },
  });
}

export async function connectReply(
  discordUserId: string,
  issuedAt: number,
  command: 'list' | 'invite' | 'rsvp' | 'availability'
) {
  const link = await createListLink(discordUserId, issuedAt);
  if (!link)
    return privateReply(
      'Connecting Discord is temporarily unavailable. Try again later.'
    );
  const url = new URL(link);
  if (command !== 'list') url.searchParams.set('command', command);
  return privateReply(
    command === 'list'
      ? 'Connect your Discord account to Groupi to see your events.'
      : `Connect your Discord account to Groupi, then run /event ${command} again.`,
    [
      {
        type: 1,
        components: [
          { type: 2, style: 5, label: 'Connect to Groupi', url: url.href },
          ...(command === 'list'
            ? [
                {
                  type: 2,
                  style: 1,
                  label: 'Show my events',
                  custom_id: 'groupi:event:list',
                },
              ]
            : []),
        ],
      },
    ]
  );
}
