import { decodeHex, encodeHex } from './encoding';

const prefix = 'groupi.discord.event-list:';
const lifetimeMs = 20 * 60 * 1000;

async function signingKey() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) return null;
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

/** A continuation proves command origin. Groupi authentication and matching OAuth still apply. */
export async function createListLink(discordUserId: string, issuedAt: number) {
  const site = process.env.SITE_URL;
  const key = await signingKey();
  if (!site || !key) return null;
  const value = `${discordUserId}.${issuedAt + lifetimeMs}`;
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(prefix + value)
  );
  const link = new URL('/discord/connect', site);
  link.searchParams.set('state', `${value}.${encodeHex(signature)}`);
  return link.toString();
}

export async function listLinkDiscordUser(state: string) {
  const match = /^(\d{1,20})\.(\d{13})\.([\da-f]{64})$/.exec(state);
  if (!match || Number(match[2]) <= Date.now()) return null;
  const [, discordUserId, expiresAt, signature] = match;
  const key = await signingKey();
  if (!key) return null;
  const verified = await crypto.subtle.verify(
    'HMAC',
    key,
    decodeHex(signature),
    new TextEncoder().encode(`${prefix}${discordUserId}.${expiresAt}`)
  );
  return verified ? discordUserId : null;
}
