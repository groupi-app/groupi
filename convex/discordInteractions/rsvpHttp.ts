import { internal } from '../_generated/api';
import type { ActionCtx } from '../_generated/server';
import { connectReply, privateReply } from './connectReply';
import {
  discordRsvpActionRow,
  discordRsvpLabels,
  parseDiscordRsvpAnswer,
  parseDiscordRsvpButton,
} from './rsvpControls';

type CommandOption = { name: string; value?: unknown; focused?: boolean };

export async function rsvpResponse(
  ctx: ActionCtx,
  {
    issuedAt,
    discordUserId,
    interactionId,
    options = [],
    customId,
  }: {
    issuedAt: number;
    discordUserId: string;
    interactionId?: string;
    options?: CommandOption[];
    customId?: string;
  }
) {
  const selection = customId
    ? parseDiscordRsvpButton(customId)
    : {
        dateKey: undefined,
        event: options.find(option => option.name === 'event')?.value,
        answer: options.find(option => option.name === 'answer')?.value,
      };
  const answer = parseDiscordRsvpAnswer(selection?.answer);
  if (!interactionId || typeof selection?.event !== 'string' || !answer)
    return privateReply(
      'Choose a Groupi event and a Yes, Maybe, or No answer.'
    );

  const result = await ctx.runMutation(internal.discordInteractions.rsvp.save, {
    discordUserId,
    interactionId,
    eventId: selection.event,
    expectedDateKey: selection.dateKey,
    answer,
  });
  if (result === 'unlinked')
    return connectReply(discordUserId, issuedAt, 'rsvp');
  if (!result)
    return privateReply(
      'This RSVP is unavailable. Open the event in Groupi to check your access.'
    );

  const buttons = [discordRsvpActionRow(result.eventId, result.dateKey)];
  if (result.status === 'dateChanged') {
    const start = `<t:${Math.floor(result.startsAt / 1000)}:F>`;
    const end =
      result.endsAt === undefined
        ? ''
        : ` to <t:${Math.floor(result.endsAt / 1000)}:F>`;
    return privateReply(
      `The event time changed to ${start}${end}. Choose your RSVP for the current date.`,
      buttons
    );
  }
  return privateReply(
    `Your RSVP was saved as **${discordRsvpLabels[answer]}**.`,
    buttons
  );
}
