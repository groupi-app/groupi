import { httpAction } from '../_generated/server';
import { resolvePasskeyConfig } from '../lib/passkeyConfig';
import { source } from './source';

export type StagingSource = { commit: string; fingerprint: string } | null;

export const stagingIdentity = httpAction(async () => {
  const origin = process.env.CONVEX_CLOUD_URL;
  if (origin !== 'https://zany-rooster-824.convex.cloud' || !source) {
    return new Response(null, { status: 404 });
  }

  const env = process.env;
  let passkey;
  try {
    passkey = resolvePasskeyConfig({
      siteUrl: env.SITE_URL,
      rpId: env.PASSKEY_RP_ID,
      androidOrigins: env.PASSKEY_ANDROID_ORIGINS,
    });
  } catch {
    // Retain identity evidence when runtime settings are invalid.
  }

  return Response.json(
    {
      deploymentId: 'zany-rooster-824',
      environment: 'staging',
      origin,
      ...source,
      configuration: {
        authOrigin:
          passkey?.siteOrigin === 'https://test.groupi.gg'
            ? 'https://test.groupi.gg'
            : null,
        passkeyRpId:
          passkey?.rpID === 'test.groupi.gg' ? 'test.groupi.gg' : null,
        fixtureWrites: env.E2E_TESTING === 'true',
        captureMode: [
          env.GROUPI_DISPOSABLE_PREVIEW,
          env.GROUPI_TEST_RUN_ID,
          env.GROUPI_TEST_RUN_EXPIRES_AT,
          env.GROUPI_TEST_DELIVERY_MODE,
        ].some(setting => setting !== undefined),
        debugAuth:
          Boolean(env.DEBUG_MAGIC_LINKS || env.DEBUG_EMAIL_VERIFICATION) ||
          env.APP_REVIEW_INBOX_ENABLED === 'true',
        emailDelivery: Boolean(env.RESEND_API_KEY),
        discordDelivery: Boolean(env.DISCORD_BOT_TOKEN),
        required: {
          auth: Boolean(env.BETTER_AUTH_SECRET),
          discordOAuth: Boolean(
            env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET
          ),
          googleOAuth:
            Boolean(env.GOOGLE_CLIENT_ID) === Boolean(env.GOOGLE_CLIENT_SECRET),
        },
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
});
