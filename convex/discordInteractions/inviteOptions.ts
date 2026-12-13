import { z } from 'zod';

const administrator = 1n << 3n;
const sendMessages = 1n << 11n;
const sendMessagesInThreads = 1n << 38n;
const useExternalApps = 1n << 50n;

export function canPostInvitePublicly(interaction: {
  context?: number;
  channel?: { type?: number };
  app_permissions?: string;
  member?: { permissions?: string };
  authorizing_integration_owners?: { '0'?: string };
}) {
  // Discord's bot DMs, user DMs, and group DMs always allow a public response.
  if (interaction.context === 1 || interaction.context === 2) return true;
  if (interaction.context !== 0 && !interaction.member) return false;

  if (interaction.authorizing_integration_owners?.['0']) {
    const thread = [10, 11, 12].includes(interaction.channel?.type ?? -1);
    const required = thread ? sendMessagesInThreads : sendMessages;
    return (
      (BigInt(interaction.app_permissions ?? '0') &
        (required | administrator)) !==
      0n
    );
  }

  // Discord's Use External Apps permission applies only to user-installed apps.
  return (
    (BigInt(interaction.member?.permissions ?? '0') &
      (useExternalApps | administrator)) !==
    0n
  );
}

const dateTimeWithZone = z.iso.datetime({ offset: true });

export function parseInviteExpiry(input: unknown) {
  const result = dateTimeWithZone.safeParse(input);
  if (!result.success) return null;
  const time = Date.parse(result.data);
  return Number.isFinite(time) && time > Date.now() ? time : null;
}
