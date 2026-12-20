import { captureDelivery } from '../deliveryCapture/adapter';
import { SignJWT, jwtVerify } from 'jose';
import { ConvexError } from 'convex/values';
import { z } from 'zod';
import { internal } from '../_generated/api';
import { httpAction, type ActionCtx } from '../_generated/server';
import { verifyDiscordInteractionSignature } from '../discordInteractions/signature';

const discord = 'https://discord.com/api/v10';
const issuer = 'groupi-discord-activity';
const instanceSchema = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/);
const userIdSchema = z.string().regex(/^\d{1,20}$/);
const requestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('join'),
    code: z.string().min(1).max(512),
    instanceId: instanceSchema,
  }),
  z.object({ action: z.literal('read') }),
  z.object({ action: z.literal('select'), eventId: z.string().min(1).max(64) }),
  z.object({
    action: z.literal('vote'),
    optionId: z.string().min(1).max(64),
    status: z.enum(['YES', 'MAYBE', 'NO']),
  }),
  z.object({
    action: z.literal('confirm'),
    optionId: z.string().min(1).max(64),
    dateTime: z.number(),
    endDateTime: z.number().nullable(),
  }),
]);
const oauthSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive(),
});
const userSchema = z.object({ id: userIdSchema });
const activitySchema = z.object({
  application_id: z.string(),
  instance_id: instanceSchema,
  users: z.array(userIdSchema),
});

function reply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

async function discordRequest(
  path: string,
  init?: RequestInit,
  timeoutMs = 8000
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${discord}${path}`, {
      ...init,
      redirect: 'error',
      signal: controller.signal,
    });
    if (response.status === 429 || response.status >= 500)
      throw new Error('Discord unavailable');
    return response.ok ? ((await response.json()) as unknown) : null;
  } finally {
    clearTimeout(timer);
  }
}

export const handler = httpAction(async (ctx, request) => {
  const appId = process.env.DISCORD_ACTIVITY_CLIENT_ID;
  const appSecret = process.env.DISCORD_ACTIVITY_CLIENT_SECRET;
  const botToken = process.env.DISCORD_ACTIVITY_BOT_TOKEN;
  if (!appId || !appSecret || !botToken)
    return reply({ message: 'The planning Activity is unavailable.' }, 503);

  const payload = requestSchema.safeParse(
    await request.json().catch(() => null)
  );
  if (!payload.success)
    return reply({ message: 'Invalid planning Activity request.' }, 400);
  const body = payload.data;
  // The app secret stays server-side and scopes these short-lived session tokens
  // to this Activity application and this audience.
  const key = new TextEncoder().encode(appSecret);
  if (body.action === 'join') {
    try {
      const credentials = oauthSchema.safeParse(
        await discordRequest('/oauth2/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: appId,
            client_secret: appSecret,
            grant_type: 'authorization_code',
            code: body.code,
          }).toString(),
        })
      );
      if (!credentials.success)
        return reply(
          {
            message:
              'Discord could not authorize you. Reopen the Activity and try again.',
          },
          401
        );
      const { access_token: accessToken, expires_in: expiresIn } =
        credentials.data;
      const [userResult, activityResult] = await Promise.all([
        discordRequest('/users/@me', {
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
        discordRequest(
          `/applications/${encodeURIComponent(appId)}/activity-instances/${encodeURIComponent(body.instanceId)}`,
          {
            headers: { Authorization: `Bot ${botToken}` },
          }
        ),
      ]);
      const user = userSchema.safeParse(userResult);
      const activity = activitySchema.safeParse(activityResult);
      if (
        !user.success ||
        !activity.success ||
        activity.data.application_id !== appId ||
        activity.data.instance_id !== body.instanceId ||
        !activity.data.users.includes(user.data.id)
      )
        return reply(
          {
            message: 'Join this planning Activity from Discord and try again.',
          },
          403
        );
      const joined = await ctx.runQuery(
        internal.discordActivity.sessions.checkLink,
        {
          discordUserId: user.data.id,
        }
      );
      if (!joined)
        return reply(
          {
            message:
              'Link this Discord account in Groupi settings, then reopen the Activity.',
          },
          403
        );
      const sessionToken = await new SignJWT({ instanceId: body.instanceId })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuer(issuer)
        .setAudience(appId)
        .setSubject(user.data.id)
        .setExpirationTime(`${Math.min(expiresIn, 7200)}s`)
        .sign(key);
      return reply({ accessToken, sessionToken });
    } catch {
      return reply(
        {
          message:
            'Could not connect to Discord planning. Try reopening the Activity.',
        },
        503
      );
    }
  }

  const token = request.headers
    .get('Authorization')
    ?.match(/^Bearer (\S+)$/)?.[1];
  const verified =
    token &&
    (await jwtVerify(token, key, {
      issuer,
      audience: appId,
      algorithms: ['HS256'],
    }).catch(() => null));
  if (!verified)
    return reply(
      {
        message:
          'This planning session expired. Reopen the Activity to reconnect.',
      },
      401
    );
  const actor = {
    instanceId: instanceSchema.parse(verified.payload.instanceId),
    discordUserId: userIdSchema.parse(verified.payload.sub),
  };
  if (body.action === 'read') {
    const state = await ctx.runQuery(
      internal.discordActivity.sessions.read,
      actor
    );
    return reply(state, state.status === 'launching' ? 202 : 200);
  }
  try {
    if (body.action === 'vote') {
      const saved = await ctx.runMutation(
        internal.discordActivity.sessions.vote,
        {
          ...actor,
          optionId: body.optionId,
          status: body.status,
        }
      );
      return saved
        ? reply({ saved })
        : reply(
            { message: 'You cannot update availability for this session.' },
            403
          );
    }
    if (body.action === 'confirm') {
      const result = await ctx.runMutation(
        internal.discordActivity.sessions.confirm,
        {
          ...actor,
          optionId: body.optionId,
          dateTime: body.dateTime,
          endDateTime: body.endDateTime,
        }
      );
      if (result === 'confirmed') return reply({ confirmed: true });
      if (result === 'denied')
        return reply(
          { message: 'You do not have permission to confirm a date.' },
          403
        );
      return reply(
        {
          message:
            'This proposal changed. Review the current event dates and try again.',
        },
        409
      );
    }
    const selected = await ctx.runMutation(
      internal.discordActivity.sessions.select,
      {
        ...actor,
        eventId: body.eventId,
      }
    );
    return selected
      ? reply({ selected })
      : reply(
          { message: 'You cannot select this event for the planning session.' },
          403
        );
  } catch (error) {
    if (!(error instanceof ConvexError)) throw error;
    const domain = z
      .object({ code: z.string(), message: z.string() })
      .safeParse(error.data);
    if (!domain.success) throw error;
    return reply(
      { message: domain.data.message },
      domain.data.code === 'FORBIDDEN' ? 403 : 409
    );
  }
});

const interactionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal(1), application_id: z.string() }),
  z.object({
    type: z.literal(2),
    application_id: z.string(),
    id: userIdSchema,
    token: z.string().min(1).max(512),
    data: z.object({ type: z.literal(4) }),
    user: userSchema.optional(),
    member: z.object({ user: userSchema }).optional(),
  }),
]);
const launchResponseSchema = z.object({
  interaction: z.object({ activity_instance_id: instanceSchema }),
});

export const launchInteraction = httpAction(async (ctx, request) => {
  const appId = process.env.DISCORD_ACTIVITY_CLIENT_ID;
  const publicKey = process.env.DISCORD_ACTIVITY_PUBLIC_KEY;
  const body = await request.arrayBuffer();
  if (
    !appId ||
    !(await verifyDiscordInteractionSignature(request, body, publicKey))
  )
    return new Response(null, { status: 401 });

  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return new Response(null, { status: 400 });
  }
  return respondToActivityLaunch(ctx, input, appId);
});

export async function respondToActivityLaunch(
  ctx: ActionCtx,
  input: unknown,
  appId: string
) {
  const parsed = interactionSchema.safeParse(input);
  if (!parsed.success || parsed.data.application_id !== appId)
    return new Response(null, { status: 400 });
  const interaction = parsed.data;
  if (interaction.type === 1) return reply({ type: 1 });

  const actor = interaction.member?.user ?? interaction.user;
  if (!actor) return new Response(null, { status: 400 });

  // An explicit callback supplies the instance ID of the launch. The SDK
  // client may load before this hook records the signed interaction's actor.
  try {
    const captured = await captureDelivery(ctx, {
      channel: 'discord',
      recipient: actor.id,
      message: JSON.stringify({ type: 12 }),
    });
    if (captured !== null)
      return new Response(null, { status: captured ? 202 : 502 });
    const callback = launchResponseSchema.safeParse(
      await discordRequest(
        `/interactions/${interaction.id}/${encodeURIComponent(interaction.token)}/callback?with_response=true`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 12 }),
        },
        2300
      )
    );
    if (!callback.success) return new Response(null, { status: 502 });
    await ctx.runMutation(internal.discordActivity.sessions.recordLaunch, {
      instanceId: callback.data.interaction.activity_instance_id,
      discordUserId: actor.id,
    });
    return new Response(null, { status: 202 });
  } catch {
    return new Response(null, { status: 502 });
  }
}
