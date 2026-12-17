import type { FullConfig } from '@playwright/test';
import { fixtureAuthConfig } from './helpers/fixture-auth';

export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use.baseURL;
  const { origin } = fixtureAuthConfig(baseURL);

  try {
    const response = await fetch(origin, {
      method: 'HEAD',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error();
  } catch {
    throw new Error(
      'The isolated browser verification web server is unavailable'
    );
  }
}
