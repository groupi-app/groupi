// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from '@sentry/nextjs';
import { observeReplayTransport } from './lib/bug-report-replay-delivery';

// Disable Sentry in development to avoid 431 header size errors
const isDev = process.env.NODE_ENV === 'development';

Sentry.init({
  enabled: !isDev,
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,

  integrations: [],
  // Preserve the public default fetch transport and all SDK-provided options.
  transport: (options: Parameters<typeof Sentry.makeFetchTransport>[0]) =>
    observeReplayTransport(Sentry.makeFetchTransport(options)),

  // Only propagate traces to non-auth API routes to avoid large headers causing 431 errors
  // Auth routes don't need distributed tracing and the baggage header can exceed header size limits
  tracePropagationTargets: [
    // Match Convex endpoints
    /\.convex\.cloud/,
    // Match same-origin API paths except auth. Anchoring prevents Convex storage
    // upload URLs from receiving tracing headers that their CORS policy rejects.
    /^\/api\/(?!auth)/,
  ],

  tracesSampleRate: isDev ? 1 : 0.2,

  // Define how likely Replay events are sampled.
  // This sets the sample rate to be 10%. You may want this to be 100% while
  // in development and sample at a lower rate in production
  replaysSessionSampleRate: 0.1,

  // Define how likely Replay events are sampled when an error occurs.
  replaysOnErrorSampleRate: 1.0,

  // Setting this option to true will print useful information to the console while you're setting up Sentry.
  debug: false,
});

// Lazy-load Replay after page is interactive to reduce initial bundle size (~30-50KB)
if (
  !isDev &&
  process.env.NEXT_PUBLIC_SENTRY_DSN &&
  typeof window !== 'undefined'
) {
  window.addEventListener(
    'load',
    () => {
      setTimeout(() => {
        void import('./lib/sentry-replay')
          .then(({ replayIntegration }) => {
            Sentry.addIntegration(replayIntegration());
          })
          .catch(error => {
            Sentry.captureException(error, {
              tags: { optionalIntegration: 'replay' },
            });
          });
      }, 3000);
    },
    { once: true }
  );
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
