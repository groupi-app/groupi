# Staging reliability

This plan records the four rounds of decisions for independently mergeable
changes to `test`. The decisions below describe planned work.
The [parent specification](https://github.com/groupi-app/groupi/issues/501)
uses the same local ticket numbers.

- [Evidence](#evidence)
- [Agreed scope](#agreed-scope)
- [Verification and rollout](#verification-and-rollout)
- [Release qualification](#release-qualification)
- [Implementation tickets](#implementation-tickets)

## Evidence

The web deployment at `7ead9fa7` and staging backend from `2876879e` used
identical web, shared and Convex sources. All 22 commit checks passed after
Mac runner retries. The checked-in browser fixtures timed out waiting for a
destination after fallback login. A private rerun supplied the missing callback
and corrected the sign-in email mock. Of 108 cases, 87 passed, 20 failed and
one was skipped. All 63 standard authenticated fixture logins reached their
destinations. The private corrections still need to land in the repository.

## Agreed scope

1. **Unsaved changes.** Reproduce WebKit Back with an edited Invite list.
   The first prompt was missing in two runs. Actual draft loss remains
   unconfirmed. Cover Invite lists in settings and inline, discussion
   composition and the Add-on builder. Use a Groupi dialog for internal
   navigation and request the native browser warning for reload or tab close
   where supported. Keep Editing
   preserves the route, draft and input focus. Discard completes the intended
   navigation once. Exercise browser Back, internal links and dismissal with
   both default navigation and the fallback.
2. **Contrast.** The home introduction and closing invitation measured 4.34:1
   against a 4.5:1 target in Chromium and WebKit. Audit the affected semantic
   combinations across bundled themes and test rendered results. Preserve
   saved backgrounds and derive readable foregrounds on web and mobile,
   including for custom themes, under [ADR 0006](adr/0006-derived-theme-presentation.md).
3. **Browser journeys.** Wait for visible sign-in controls and verify keyboard
   focus on Continue with email. Follow the single-date wizard through Permissions
   and Add-ons. Verify saved content through reload, the parent feed and intended
   navigation for each role. Legacy Group poll, form and list indexes should lead
   eligible managers to the matching Content settings section and ordinary
   members to the Group feed. Verify both roles and individual links under
   the viewer’s permissions. Test that a saved vote survives reload separately
   from the navigation assertions.
4. **Username validation.** Show inline feedback as people type during onboarding and
   profile editing. Trim and lowercase input. Accept 3–50 ASCII letters,
   digits, underscores or hyphens. Share format rules across web, mobile
   and backend. Debounce availability checks on valid input. Block invalid
   or taken names and pending checks. Enforce uniqueness on the server.
5. **Authenticated verification.** Repair the fallback login callback and
   intercept the actual sign-in email request. Confirm the intended identity
   and destination. Automate Chromium, Firefox and WebKit on a disposable preview
   after verifying isolation. Retain the existing
   [readiness checks](verification-readiness.md).
6. **Expo ownership.** Align the app config, release validator, configuration
   test and release guide with `@groupi-app/groupi-mobile`. The local preview
   commit `1b6b5bb8` covered only the first two. Preserve the project ID, native
   identifiers, update URLs and runtime 2. Keep Sentry and the runtime upgrade
   separate. Check project identity, application identifiers, updates and
   environment routing in CI. Verify preview builds target staging and
   production builds target production.
7. **Fixture cleanup.** Track ownership, verify cleanup and recover safely
   after interruption. Include the 20 orphaned last-seen rows observed in
   the staging comparison. Require evidence tying each record to a fixture
   before removal. Preserve existing users, content and shared presence rooms.
8. **Delivery.** Require regression coverage for each fix and combined staging
   verification after integration. Live Discord and physical-device testing
   remain deferred.

## Verification and rollout

[ADR 0014](adr/0014-isolated-authenticated-browser-verification.md) reserves
persistent staging for human QA. After a staging deployment, provision a fresh
Convex deployment and Vercel preview from the same commit. Verify each deployment
independently before any fixture writes. Run Chromium, Firefox and WebKit in
parallel against that pair.

Use synthetic identities and run-specific temporary credentials. Keep production
credentials out of the environment. Capture email, push, Discord and webhook
deliveries with test-only adapters. Tests can inspect delivery intent without
contacting providers. Block setup if isolation cannot be established.

Allow at most two active environments. Supersede queued staging work when a
newer revision arrives. Retire superseded resources safely and support explicit
requests for a particular release candidate.

Track run ownership and expiry durably. Immediately clean up fixtures, revoke
temporary credentials and destroy both deployments when a run ends. Recover
abandoned resources on a schedule. Failure to confirm cleanup fails verification.
Protect shared presence rooms and other people's data. For historical last-seen
records, remove only positively identified fixture rows and report ambiguous
ones separately. Age and an absent profile alone cannot establish ownership.

| Resource                                   | Policy               |
| ------------------------------------------ | -------------------- |
| Abandoned environments and fixture records | Expire after 2 hours |
| Recovery sweep                             | Every 30 minutes     |
| Sanitized failure reports                  | Retain for 14 days   |
| Sanitized passing reports                  | Retain for 7 days    |

Exclude credentials, session tokens and unredacted verification links from all
diagnostic artifacts, including browser traces and attachments. Disable captures
during authentication. Publish only explicitly permitted, sanitized artifacts.
Withhold unsafe output and fail verification if safe publication cannot be
established. Keep deployment identifiers, ownership and cleanup receipts outside
the disposable environment so they survive runner interruption and teardown.

## Release qualification

Keep fast checks on every PR. Initially run authenticated browser checks after
staging deployments for observation. Require 10 consecutive clean staging runs
before making verification mandatory for promotion to production.

A clean run passes all three browser projects with no unexpected skips, no
retry-dependent passes, no external deliveries and confirmed cleanup of data
and environments. Classify infrastructure failures separately. Preserve retries
for diagnosis. A recovered failure counts as flaky and requires a fresh clean
run for promotion.

Infrastructure failures pause the streak and block normal promotion until
resolved. Product failures, flaky tests, unexpected skips and unconfirmed
cleanup reset it. Browser exceptions require a reason, a tracking issue,
alternative coverage where feasible and a review date. Report results per
browser, exceptions, flakes, cleanup, environment status and qualification
progress in GitHub summaries.

Once enforced, check every candidate entering `main`, including automated
versioning PRs. Reuse evidence only when the resulting application source is
demonstrably identical. Recheck changes to the prospective merge result.
Verification grants no permission to deploy or submit to app stores.

An emergency infrastructure override requires explicit authorization each
time. Record the reason, exact commit, unavailable checks and required
follow-up verification. Never automatically bypass product or security failures.

**Staging ready** requires all product fixes and testing infrastructure to be
deployed and independently verified together. **Release enforcement ready**
requires the qualifying streak and active promotion protection. Complete the
initiative only after both milestones and all twelve tickets are complete.

## Implementation tickets

Use one parent specification with individually reviewable tickets. Require
regression tests for each fix and verify the combined candidate on staging.
The priorities below reflect the agreed scope, not execution order.

| ID  | Ticket                                       | Priority |
| --- | -------------------------------------------- | -------- |
| 1   | Shared unsaved-changes protection            | High     |
| 2   | Theme contrast and accessibility             | High     |
| 3   | Shared username validation                   | High     |
| 4   | Authenticated browser fixture repair         | High     |
| 5   | Browser journey modernization                | High     |
| 6   | Expo ownership and configuration validation  | High     |
| 7   | Fixture ownership and cleanup guarantees     | High     |
| 8   | Historical orphan remediation                | Medium   |
| 9   | Disposable environment provisioning          | High     |
| 10  | External delivery isolation                  | High     |
| 11  | Automated browser verification and reporting | High     |
| 12  | Production release enforcement               | Medium   |

The browser journeys and product fixes can proceed alongside the Expo change.
Automated authenticated runs depend on reliable fixture login, isolated delivery
and verified cleanup. Release enforcement depends on the qualification period.

See the [browser promotion runbook](browser-promotion.md) for activation,
candidate verification, the rehearsal and emergency incident recording.
