import { internal } from '../_generated/api';
import type { ActionCtx } from '../_generated/server';
import {
  discordRsvpActionRow,
  discordRsvpLabels,
  parseDiscordRsvpAnswer,
  parseDiscordRsvpButton,
} from './rsvpControls';

type CommandOption = { name: string; value?: unknown; focused?: boolean };

export async function rsvpResponse(
  ctx: ActionCtx,
  privateReply: (content: string, components?: unknown[]) => Response,
  {
    discordUserId,
    interactionId,
    options = [],
    customId,
  }: {
    discordUserId: string;
    interactionId?: string;
    options?: CommandOption[];
    customId?: string;
  }
) {
  const selection = customId
    ? parseDiscordRsvpButton(customId)
    : {
        event: options.find(option => option.name === 'event')?.value,
        answer: options.find(option => option.name === 'answer')?.value,
      };
  const answer = parseDiscordRsvpAnswer(selection?.answer);
  if (!interactionId || typeof selection?.event !== 'string' || !answer)
    return privateReply(
      'Choose a Groupi event and a Yes, Maybe, or No answer.'
    );

  const eventId = await ctx.runMutation(
    internal.discordInteractions.rsvp.save,
    {
      discordUserId,
      interactionId,
      eventId: selection.event,
      answer,
    }
  );
  if (!eventId)
    return privateReply(
      'This RSVP is unavailable. Open the event in Groupi to check your access.'
    );

  return privateReply(
    `Your RSVP was saved as **${discordRsvpLabels[answer]}**.`,
    [discordRsvpActionRow(eventId)]
  );
}

export async function rsvpAutocomplete(
  ctx: ActionCtx,
  discordUserId: string | undefined,
  options: CommandOption[] = []
) {
  const search = options.find(
    option => option.name === 'event' && option.focused
  )?.value;
  const choices =
    discordUserId && typeof search === 'string'
      ? await ctx.runQuery(internal.discordInteractions.rsvp.autocomplete, {
          discordUserId,
          search,
        })
      : [];
  return Response.json({ type: 8, data: { choices } });
}
