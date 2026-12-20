'use client';

import { useConvexAuth } from 'convex/react';
import { useHydrated } from '@/hooks/use-hydrated';

/** Keeps route loading UI stable until the route's own boundary hydrates. */
export function useRouteAuth() {
  const hydrated = useHydrated();
  const { isAuthenticated, isLoading } = useConvexAuth();
  return {
    isAuthenticated: hydrated && isAuthenticated,
    isLoading: !hydrated || isLoading,
  };
}
