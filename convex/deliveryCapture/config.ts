export const deliveryChannels = [
  'email',
  'push',
  'discord',
  'webhook',
] as const;

const forbiddenSettings = [
  'RESEND_API_KEY',
  'EXPO_ACCESS_TOKEN',
  'DISCORD_BOT_TOKEN',
  'DISCORD_ACTIVITY_BOT_TOKEN',
  'DISCORD_ACTIVITY_CLIENT_SECRET',
  'DISCORD_CLIENT_SECRET',
  'GOOGLE_CLIENT_SECRET',
  'GROQ_API_KEY',
  'DEBUG_MAGIC_LINKS',
  'DEBUG_EMAIL_VERIFICATION',
  'APP_REVIEW_INBOX_ENABLED',
];

export function configuredDeliveryRun(runId: string) {
  if (!runId || process.env.GROUPI_TEST_RUN_ID !== runId) {
    throw new Error('Delivery run ownership could not be established');
  }
  return runId;
}

export function requireDeliveryCapture(runId: string) {
  configuredDeliveryRun(runId);
  const expiresAt = Number(process.env.GROUPI_TEST_RUN_EXPIRES_AT);
  if (
    process.env.GROUPI_TEST_DELIVERY_MODE !== 'capture' ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= Date.now() ||
    forbiddenSettings.some(setting => process.env[setting])
  ) {
    throw new Error('Isolated delivery configuration unavailable');
  }
  return { runId, expiresAt, channels: [...deliveryChannels] };
}

export function deliveryCaptureConfig() {
  const {
    GROUPI_TEST_RUN_ID,
    GROUPI_TEST_DELIVERY_MODE,
    GROUPI_TEST_RUN_EXPIRES_AT,
  } = process.env;
  if (
    process.env.GROUPI_DISPOSABLE_PREVIEW === undefined &&
    GROUPI_TEST_RUN_ID === undefined &&
    GROUPI_TEST_DELIVERY_MODE === undefined &&
    GROUPI_TEST_RUN_EXPIRES_AT === undefined
  )
    return null;
  return requireDeliveryCapture(GROUPI_TEST_RUN_ID ?? '');
}
