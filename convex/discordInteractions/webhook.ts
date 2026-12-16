import type { ActionCtx } from '../_generated/server';
import { captureDelivery } from '../deliveryCapture/adapter';

type Reply = {
  type: number;
  data: {
    content: string;
    flags?: number;
    allowed_mentions?: { parse: string[] };
    components?: unknown[];
  };
};

type Delivery = 'sent' | 'finished' | 'uncertain' | number;

async function send(
  ctx: ActionCtx,
  appId: string,
  url: string,
  method: 'PATCH' | 'POST',
  data: Reply['data'],
  publicFollowup = false
): Promise<Delivery> {
  const captured = await captureDelivery(ctx, {
    channel: 'discord',
    recipient: appId,
    message: JSON.stringify(data),
  });
  if (captured !== null) return captured ? 'sent' : 'finished';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      redirect: 'error',
      signal: controller.signal,
    });
    if (response.ok) return 'sent';
    if (response.status === 429) {
      const result = await response.json().catch(() => null);
      const retryAfter = result?.retry_after;
      return typeof retryAfter === 'number' && Number.isFinite(retryAfter)
        ? retryAfter * 1000
        : 1000;
    }
    // A scheduled response can briefly race the initial Discord acknowledgement.
    // Retry edits on transient failures. A POST could already have created a
    // followup even when the result is lost.
    if (
      (response.status === 404 && !publicFollowup) ||
      (method === 'PATCH' && response.status >= 500)
    )
      return 1000;
    return response.status >= 500 ? 'uncertain' : 'finished';
  } catch {
    return method === 'PATCH' ? 1000 : 'uncertain';
  } finally {
    clearTimeout(timeout);
  }
}

function webhookUrl(appId: string, token: string) {
  return `https://discord.com/api/v10/webhooks/${appId}/${encodeURIComponent(token)}`;
}

export async function editInviteDeliveryStatus(
  ctx: ActionCtx,
  appId: string,
  token: string,
  content: string
) {
  const delivery = await send(
    ctx,
    appId,
    `${webhookUrl(appId, token)}/messages/@original`,
    'PATCH',
    {
      content,
      allowed_mentions: { parse: [] },
    }
  );
  return typeof delivery === 'number' ? delivery : null;
}

export async function sendInteractionResponse(
  ctx: ActionCtx,
  {
    appId,
    token,
    updateMessage,
    reply,
  }: {
    appId: string;
    token: string;
    updateMessage: boolean;
    reply: Reply;
  }
) {
  const url = webhookUrl(appId, token);
  const original = `${url}/messages/@original`;
  const { flags, ...data } = reply.data;
  if (updateMessage && reply.type !== 7) {
    const followup = await send(ctx, appId, url, 'POST', {
      ...data,
      flags: 64,
    });
    return typeof followup === 'number' ? followup : null;
  }

  const sharePublicly = reply.type === 4 && flags !== 64;
  const privateCopy = sharePublicly
    ? {
        ...data,
        content: `Copy this invite link to share it yourself:\n${data.content}`,
      }
    : data;
  const edited = await send(ctx, appId, original, 'PATCH', privateCopy);
  if (typeof edited === 'number') return edited;
  if (!sharePublicly) return null;
  if (edited !== 'sent') {
    const fallback = await send(ctx, appId, url, 'POST', {
      ...privateCopy,
      flags: 64,
    });
    return typeof fallback === 'number' ? fallback : null;
  }

  const published = await send(ctx, appId, url, 'POST', data, true);
  if (typeof published === 'number') return published;
  if (published === 'sent') return null;

  const status =
    published === 'uncertain'
      ? 'Groupi could not confirm whether the invitation was posted.'
      : 'The invitation was not posted.';
  const content = `${status} ${privateCopy.content}`;
  const delay = await editInviteDeliveryStatus(ctx, appId, token, content);
  return delay === null ? null : { delay, inviteDeliveryStatus: content };
}
