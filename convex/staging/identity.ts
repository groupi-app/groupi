import { httpAction } from '../_generated/server';
import { source } from './source';

export type StagingSource = { commit: string; fingerprint: string } | null;

export const stagingIdentity = httpAction(async () => {
  const origin = process.env.CONVEX_CLOUD_URL;
  if (origin !== 'https://zany-rooster-824.convex.cloud' || !source) {
    return new Response(null, { status: 404 });
  }

  return Response.json(
    {
      deploymentId: 'zany-rooster-824',
      environment: 'staging',
      origin,
      ...source,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
});
