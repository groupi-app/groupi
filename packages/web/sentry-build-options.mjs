/**
 * Build-only isolation for test/CI. Runtime Sentry and Replay are unchanged.
 * Explicit production deployments always retain the normal release pipeline.
 * @param {Record<string, string | undefined>} env
 */
export function sentryBuildIsolationOptions(env) {
  if (env.VERCEL_ENV === 'production') return {};

  const ci = env.CI === 'true' || env.CI === '1';
  const testBranch = env.VERCEL_GIT_COMMIT_REF === 'test';
  const reportPreview =
    env.VERCEL_ENV === 'preview' &&
    env.VERCEL_GIT_COMMIT_REF === 'codex/report-bug-test';
  // Local verification can use production-mode Next compilation without
  // declaring itself a production deployment or mutating Sentry releases.
  const localVerification =
    env.GROUPI_TEST_BUILD === '1' &&
    !env.VERCEL &&
    !env.VERCEL_ENV &&
    env.VERCEL_GIT_COMMIT_REF !== 'main';

  if (!ci && !testBranch && !reportPreview && !localVerification) return {};
  return {
    // Prevent the build plugin from inferring a Vercel deploy from its token.
    authToken: '',
    telemetry: false,
    sourcemaps: { disable: true },
    release: { create: false, finalize: false },
  };
}
