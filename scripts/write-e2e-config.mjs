import { mkdirSync, writeFileSync } from 'node:fs';

import { stagingSource } from './staging-source.mjs';

const staging =
  process.env.VERCEL_GIT_COMMIT_REF === 'test' &&
  process.env.VERCEL_ENV === 'preview';
const source = staging ? stagingSource(process.env.VERCEL_GIT_COMMIT_SHA) : {};

const directory = 'packages/web/public/.well-known';
mkdirSync(directory, { recursive: true });
writeFileSync(
  `${directory}/e2e-config.json`,
  JSON.stringify({
    deploymentHost: process.env.VERCEL_URL,
    ...(staging && {
      deploymentId: process.env.VERCEL_DEPLOYMENT_ID,
      projectId: process.env.VERCEL_PROJECT_ID,
      convexSiteUrl: process.env.NEXT_PUBLIC_CONVEX_SITE_URL,
      ...source,
    }),
    convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL,
    branch: process.env.VERCEL_GIT_COMMIT_REF,
    commit: process.env.VERCEL_GIT_COMMIT_SHA,
    environment: process.env.VERCEL_ENV,
    timestamp: new Date().toISOString(),
  })
);
