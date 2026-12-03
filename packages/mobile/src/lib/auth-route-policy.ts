export type AuthRouteDecision =
  | { kind: 'loading' }
  | { kind: 'allow' }
  | { kind: 'sign-in'; returnTo: string | null }
  | { kind: 'onboarding'; returnTo: string | null }
  | { kind: 'return-to'; destination: string }
  | { kind: 'home' };

interface AuthRouteState {
  isLoading: boolean;
  isAuthenticated: boolean;
  needsOnboarding: boolean | null | undefined;
  rootSegment?: string;
  pathname: string;
  returnTo?: string;
}

const SAFE_RETURN_PATH =
  /^\/(?:g\/[^/?#]+|groups\/[^/?#]+(?:\/(?:members|invitations|bans|apply|applications|events|forms(?:\/(?:create|policy|[^/?#]+(?:\/(?:manage|history|results))?))?|polls(?:\/(?:create|policy|[^/?#]+(?:\/(?:manage|history|results))?))?|lists(?:\/(?:create|policy|[^/?#]+(?:\/(?:manage|own))?))?|questionnaire(?:\/(?:settings|answers|history))?))?|invite\/[^/?#]+|event\/[^/?#]+(?:\/[^?#]*)?|profile\/[^/?#]+|settings(?:\/[^?#]*)?|friends(?:\/[^?#]*)?|invites(?:\/[^?#]*)?|create-event(?:\/[^?#]*)?|discover|notifications|you)?$/;
const SAFE_GROUP_DESTINATION =
  /^\/groups(?:\?tab=invited|\/[a-zA-Z0-9_-]+\/settings(?:\/(?:addons|content|membership|admissions|details|ownership))?)?$/;
const SAFE_GROUP_GUEST_INVITE = /^\/invite\/[a-zA-Z0-9_-]+\?kind=group-guest$/;

export function groupsDirectoryPath(tab?: string | null) {
  return tab === 'invited' ? '/groups?tab=invited' : '/groups';
}

export function getSafeAuthReturnPath(value?: string): string | null {
  const rawCandidate = value?.trim();
  let candidate: string | undefined;
  try {
    // Expo Linking encodes an already-escaped callback query once more when it
    // converts a relative callback into a custom-scheme URL.
    candidate = rawCandidate ? decodeURIComponent(rawCandidate) : undefined;
  } catch {
    return null;
  }
  if (
    !candidate ||
    candidate.startsWith('//') ||
    candidate.includes('\\') ||
    (!SAFE_RETURN_PATH.test(candidate) &&
      !SAFE_GROUP_GUEST_INVITE.test(candidate) &&
      SAFE_GROUP_DESTINATION.exec(candidate)?.[0] !== candidate)
  ) {
    return null;
  }

  return candidate;
}

export function getAuthRouteDecision({
  isLoading,
  isAuthenticated,
  needsOnboarding,
  rootSegment,
  pathname,
  returnTo,
}: AuthRouteState): AuthRouteDecision {
  const isAuthRoute = rootSegment === '(auth)';
  const isInviteRoute = rootSegment === 'invite' || rootSegment === 'g';
  const isEventPreview =
    rootSegment === 'event' && /^\/event\/[^/?#]+\/preview$/.test(pathname);

  // Keep the current public route mounted when a signed-out session refreshes.
  // Replacing the navigator would lose the link or the in-progress sign-in.
  if (
    !isAuthenticated &&
    (isInviteRoute || (isAuthRoute && pathname === '/sign-in'))
  ) {
    return { kind: 'allow' };
  }

  if (isLoading) return { kind: 'loading' };

  if (!isAuthenticated) {
    if (isAuthRoute || isEventPreview) return { kind: 'allow' };
    return {
      kind: 'sign-in',
      returnTo: getSafeAuthReturnPath(pathname),
    };
  }

  if (needsOnboarding === undefined || needsOnboarding === null) {
    return { kind: 'loading' };
  }

  if (needsOnboarding && rootSegment !== 'onboarding') {
    return {
      kind: 'onboarding',
      returnTo:
        getSafeAuthReturnPath(returnTo) ?? getSafeAuthReturnPath(pathname),
    };
  }

  if (!needsOnboarding && (isAuthRoute || rootSegment === 'onboarding')) {
    const destination = getSafeAuthReturnPath(returnTo);
    if (destination) return { kind: 'return-to', destination };
    return { kind: 'home' };
  }

  return { kind: 'allow' };
}
