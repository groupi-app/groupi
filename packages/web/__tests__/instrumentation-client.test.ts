import type { BrowserOptions } from '@sentry/nextjs';
import { describe, expect, it, vi } from 'vitest';

const { init } = vi.hoisted(() => ({
  init: vi.fn<(options: BrowserOptions) => void>(),
}));

vi.mock('@sentry/nextjs', () => ({
  init,
  captureRouterTransitionStart: vi.fn(),
}));

import '../instrumentation-client';

// Sentry matches full URLs and also the pathname for same-origin requests.
function propagatesTrace(url: string) {
  const parsed = new URL(url, window.location.origin);
  const candidates = [parsed.href];
  if (parsed.origin === window.location.origin) {
    candidates.push(parsed.pathname);
  }
  const targets = init.mock.calls[0][0].tracePropagationTargets ?? [];
  return candidates.some(candidate =>
    targets.some(target =>
      typeof target === 'string'
        ? candidate.includes(target)
        : target.test(candidate)
    )
  );
}

describe('Sentry trace propagation', () => {
  it.each([
    'https://example.convex.site/api/uploads/app?token=test-upload',
    'https://example.convex.site/api/uploads/app?token=test-upload&next=/api/events',
  ])('does not add CORS-blocked tracing headers to storage upload %s', url => {
    expect(propagatesTrace(url)).toBe(false);
  });

  it('keeps tracing for Convex functions and same-origin API requests', () => {
    expect(propagatesTrace('https://example.convex.cloud/api/mutation')).toBe(
      true
    );
    expect(propagatesTrace('/api/events')).toBe(true);
    expect(propagatesTrace('/api/auth/sign-in')).toBe(false);
  });
});
