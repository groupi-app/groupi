'use client';

import { useHydrated } from '@/hooks/use-hydrated';
import { useSession } from '@/lib/auth-client';
import { useConvexAuth } from 'convex/react';
import { useRouter, usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { useNeedsOnboardingFromContext } from '@/context/global-user-context';

interface AuthenticatedLayoutProps {
  children: React.ReactNode;
  /**
   * Where to redirect if not authenticated.
   * Defaults to /sign-in
   */
  redirectTo?: string;
  /**
   * Skip onboarding check. Use this for layouts that should render
   * even if onboarding is incomplete (e.g., the onboarding page itself).
   */
  skipOnboardingCheck?: boolean;
  /** Route-specific, data-free loading UI while authentication is unresolved. */
  loadingFallback?: React.ReactNode;
}

/**
 * Layout-level authentication boundary.
 *
 * Use this in layout.tsx files to protect entire route groups.
 * Uses Better Auth's useSession() for instant client-side auth checks
 * (reads from cookies/localStorage, no server round-trip needed).
 *
 * For components that need user profile data, use useAuthState() instead.
 *
 * Benefits:
 * - Instant auth check (no server call)
 * - Single auth check per route group
 * - Consistent loading experience
 * - No duplicate auth checks when navigating between protected pages
 */
export function AuthenticatedLayout({
  children,
  redirectTo = '/sign-in',
  skipOnboardingCheck = false,
  loadingFallback = <AuthLoadingSpinner />,
}: AuthenticatedLayoutProps) {
  const hydrated = useHydrated();
  const { data: session, isPending } = useSession();
  const { isLoading: isConvexAuthLoading } = useConvexAuth();
  const router = useRouter();
  const pathname = usePathname();

  const isAuthenticated = !!session?.user;

  // Use global context for onboarding status (avoids duplicate queries)
  const { data: needsOnboarding } = useNeedsOnboardingFromContext();

  useEffect(() => {
    if (hydrated && !isPending && !isAuthenticated) {
      // Preserve the intended destination for post-login redirect
      const returnUrl = encodeURIComponent(pathname);
      router.push(`${redirectTo}?returnUrl=${returnUrl}`);
    }
  }, [hydrated, isAuthenticated, isPending, router, redirectTo, pathname]);

  // Match the server shell even if auth resolved before this boundary hydrated.
  if (!hydrated || isPending) {
    return <>{loadingFallback}</>;
  }

  // Show loading spinner while redirecting to sign-in
  if (!isAuthenticated) {
    return <>{loadingFallback}</>;
  }

  // Show loading spinner while Convex is re-authenticating
  // (e.g., during account switch). This prevents child queries from
  // firing with a stale auth token and hitting the error boundary.
  if (isConvexAuthLoading) {
    return <>{loadingFallback}</>;
  }

  // Show loading spinner while checking onboarding status
  // null = auth not synced with Convex yet, undefined = query loading
  if (
    !skipOnboardingCheck &&
    (needsOnboarding === undefined || needsOnboarding === null)
  ) {
    return <>{loadingFallback}</>;
  }

  // Show loading spinner while redirecting to onboarding
  // (OnboardingRedirectWrapper handles the actual redirect)
  if (!skipOnboardingCheck && needsOnboarding === true) {
    return <>{loadingFallback}</>;
  }

  return <>{children}</>;
}

/**
 * Simple centered loading spinner for auth checks.
 * Used during authentication and onboarding status checks.
 */
function AuthLoadingSpinner() {
  return (
    <div className='flex items-center justify-center min-h-[50vh]'>
      <Loader2 className='h-8 w-8 animate-spin text-muted-foreground' />
    </div>
  );
}
