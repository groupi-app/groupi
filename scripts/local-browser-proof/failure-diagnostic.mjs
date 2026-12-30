const categories = [
  'assertion',
  'strict-locator',
  'timeout',
  'interrupted',
  'backend-validation',
  'backend-conflict',
  'backend-auth',
  'backend-rate-limit',
  'backend-http-server',
  'backend-http-other',
  'backend-fixture-login-transport',
  'backend-fixture-login-http',
  'backend-fixture-login-mutation',
  'backend-fixture-login-response',
  'backend-other',
  'page-hydration',
  'page-hydration-text',
  'page-hydration-html',
  ...['shell', 'header', 'main', 'footer', 'unknown'].map(
    region => `page-hydration-html-${region}`
  ),
  ...[
    'preserved',
    'header',
    'main',
    'footer',
    'mixed',
    'replaced',
    'unobserved',
  ].map(mask => `page-hydration-html-dom-${mask}`),
  'page-hydration-boundary',
  'page-hydration-root',
  'page-service-worker',
  'page-content-security-policy',
  'page-closed',
  'page-navigation-abort',
  'page-abort',
  'page-network',
  'page-chunk-load',
  'page-resize-observer',
  'page-script-error',
  'page-reference',
  'page-type',
  'page-runtime',
  'page-react-depth',
  'page-react-minified',
  'other',
];
const phases = [
  'setup',
  'account-add',
  'account-onboard',
  'account-switch',
  'account-reload',
  'account-sign-out',
  'account-signed-out-session',
  'account-return-to-sign-in',
  'bring-create',
  'bring-before-claim',
  'bring-compete',
  'bring-after-claim',
  'realtime-feed-redirected',
  'realtime-feed-event-loading',
  'realtime-feed-event-error',
  'realtime-feed-absent',
  'realtime-feed-loading',
  'realtime-feed-error',
  'realtime-feed-nonempty',
  'realtime-feed-other',
  'realtime-feed-unavailable',
  'shared-post',
  'shared-post-route',
  'shared-post-editor',
  'shared-post-title',
  'shared-event-post-return',
  'shared-form',
  'shared-list',
  'shared-poll',
  'shared-reopen',
  'shared-reopen-form',
  'shared-reopen-form-loading',
  'shared-reopen-form-value',
  'shared-reopen-list',
  'shared-reopen-poll',
  'shared-group-navigation',
  'shared-group-manager-index',
  'shared-group-member-index',
  'shared-group-member-feed-api',
  'shared-group-member-feed-absent',
  'shared-group-member-feed-error',
  'shared-group-member-feed-loading',
  'shared-group-member-feed-loading-form',
  'shared-group-member-feed-loading-list',
  'shared-group-member-feed-loading-poll',
  'shared-group-member-poll-loading',
  'shared-group-member-feed-missing-form',
  'shared-group-member-feed-missing-list',
  'shared-group-member-feed-missing-poll',
  'shared-group-member-form',
  'shared-group-member-list',
  'shared-group-member-poll',
  'shared-group-cross-parent',
  'shared-group-manager-unload',
  'shared-group-member-management',
  'shared-chooser-disabled',
  'shared-chooser-disabled-background',
  'shared-chooser-disabled-event-layout',
  'shared-chooser-disabled-group-policies',
  'shared-chooser-disabled-group-desktop',
  'shared-chooser-layout-changed',
  'shared-chooser-disappeared',
  'shared-legacy',
  'shared-revisit-event-feed',
  'shared-revisit-group-feed',
  'shared-page-health',
  'permissions-auth',
  'permissions-entities',
  'permissions-owner-save',
  'permissions-owner-reload',
  'permissions-attendee-settings',
  'permissions-owner-group',
  'permissions-attendee-group',
  'permissions-attendee-group-auth',
  'permissions-attendee-group-ready',
  'permissions-fixture-auth-issue',
  'permissions-fixture-auth-fallback',
  'permissions-fixture-auth-verify',
  'permissions-fixture-auth-callback',
  'permissions-fixture-auth-landing',
  'permissions-fixture-auth-session',
  'permissions-fixture-auth-final-location',
  'permissions-attendee-group-api',
  'permissions-attendee-group-navigation',
  'permissions-attendee-group-signed-out',
  'permissions-attendee-group-loading',
  'description-open',
  'description-whitespace',
  'unknown',
];

const routes = [
  'other',
  'group-content-settings',
  ...['event', 'group'].flatMap(scope =>
    [
      'feed',
      'addon',
      'post',
      'forms-create',
      'forms-view',
      'lists-create',
      'lists-view',
      'polls-create',
      'polls-view',
    ].map(page => `${scope}-${page}`)
  ),
];

const hydrationSites = [
  'host-element',
  'host-text',
  'boundary-marker',
  'form-marker',
  'unclaimed-node',
];

export function validFailureDiagnostic(entry, cases) {
  if (!Array.isArray(entry) || ![5, 6, 7].includes(entry.length)) return false;
  const [caseId, retry, category, phase, line, route, callSite] = entry;
  return (
    typeof caseId === 'string' &&
    /^[a-f0-9]{64}$/.test(caseId) &&
    Number.isInteger(retry) &&
    retry >= 0 &&
    retry < 3 &&
    ['failed', 'timedOut', 'interrupted'].includes(cases[caseId]?.[retry]) &&
    categories.includes(category) &&
    phases.includes(phase) &&
    Number.isInteger(line) &&
    line >= 1 &&
    line <= 100_000 &&
    (entry.length === 5 ||
      (category.startsWith('page-') && routes.includes(route))) &&
    (entry.length < 7 ||
      (category.startsWith('page-hydration') &&
        hydrationSites.includes(callSite)))
  );
}

export function uniqueFailureDiagnostics(entries, cases) {
  const seen = new Set();
  return entries.filter(entry => {
    if (!validFailureDiagnostic(entry, cases)) return false;
    const key = entry[0] + ':' + entry[1];
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
