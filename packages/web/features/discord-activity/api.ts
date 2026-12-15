import { DiscordSDK, RPCCloseCodes } from '@discord/embedded-app-sdk';
import type { FunctionReturnType } from 'convex/server';
import type { internal } from '@/convex/_generated/api';

type Join = { action: 'join'; instanceId: string; code: string };
type Read = { action: 'read' };
type Select = { action: 'select'; eventId: string };
export type Vote = {
  action: 'vote';
  optionId: string;
  status: 'YES' | 'MAYBE' | 'NO';
};
export type Confirm = {
  action: 'confirm';
  optionId: string;
  dateTime: number;
  endDateTime: number | null;
};
export type ActivityWrite = Select | Vote | Confirm;

export type ActivityState = FunctionReturnType<
  typeof internal.discordActivity.sessions.read
>;

type ActivityResponse = {
  join: { accessToken: string; sessionToken: string };
  read: ActivityState;
  select: { selected: true };
  vote: { saved: true };
  confirm: { confirmed: true };
};

export class ActivityRequestError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }

  get retryable() {
    return (
      this.status < 400 ||
      this.status >= 500 ||
      this.status === 408 ||
      this.status === 429
    );
  }
}

export async function activityRequest<
  Payload extends Join | Read | ActivityWrite,
>(
  payload: Payload,
  {
    token,
    signal,
  }: { signal: AbortSignal } & (Payload extends Join
    ? { token?: never }
    : { token: string })
): Promise<ActivityResponse[Payload['action']]> {
  const response = await fetch('/activity-api/api/discord-activity', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
    credentials: 'omit',
    signal: AbortSignal.any([
      signal,
      AbortSignal.timeout(payload.action === 'join' ? 20_000 : 8_000),
    ]),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const message =
      typeof result?.message === 'string'
        ? result.message
        : 'Could not load Discord planning. Reopen the Activity to try again.';
    throw new ActivityRequestError(message, response.status);
  }
  return result;
}

export async function connectDiscord(clientId: string, signal: AbortSignal) {
  if (!clientId || window.parent === window)
    throw new Error(
      'Open Groupi Planning from Discord to start or join an Activity.'
    );
  if (!new URLSearchParams(window.location.search).has('frame_id'))
    throw new Error('Open Groupi Planning from the Discord App Launcher.');

  const sdk = new DiscordSDK(clientId, { disableConsoleLogOverride: true });
  function close() {
    sdk.close(RPCCloseCodes.CLOSE_NORMAL, 'Activity closed');
  }
  signal.addEventListener('abort', close, { once: true });
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
  let abort = () => {};
  const canceled = new Promise<never>((_, reject) => {
    abort = () =>
      reject(
        new Error(
          'Discord could not connect. Reopen the Activity and try again.'
        )
      );
    if (deadline.aborted) abort();
    else deadline.addEventListener('abort', abort, { once: true });
  });

  async function authenticate() {
    await sdk.ready();
    deadline.throwIfAborted();
    const { code } = await sdk.commands.authorize({
      client_id: clientId,
      response_type: 'code',
      state: '',
      prompt: 'none',
      scope: ['identify'],
    });
    deadline.throwIfAborted();
    const { accessToken, sessionToken } = await activityRequest(
      { action: 'join', instanceId: sdk.instanceId, code },
      { signal: deadline }
    );
    deadline.throwIfAborted();
    const auth = await sdk.commands.authenticate({ access_token: accessToken });
    if (!auth)
      throw new Error(
        'Discord could not authorize you. Reopen the Activity and try again.'
      );
    deadline.throwIfAborted();
    return sessionToken;
  }

  try {
    return await Promise.race([authenticate(), canceled]);
  } catch (error) {
    if (!signal.aborted) close();
    signal.removeEventListener('abort', close);
    throw error;
  } finally {
    deadline.removeEventListener('abort', abort);
  }
}
