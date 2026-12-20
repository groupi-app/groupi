# PR #514 reconciliation

[PR #531](https://github.com/groupi-app/groupi/pull/531) landed on `test` at
`8f422895` and supersedes #514. At `c1dea2d3`, the [browser suite](https://github.com/groupi-app/groupi/actions/runs/50400231714)
passed 315 cases and [CI](https://github.com/groupi-app/groupi/actions/runs/50400231809)
passed. [PR #561](https://github.com/groupi-app/groupi/pull/561) preserves the
deployment host assertion alongside the hosted smoke rehearsal. Retain the
original branch and review history. The historical comparison below records
the disposition of each path. [Operational acceptance](staging-operations.md)
and [activation](agents/workflow.md#deferred-activation-gates) remain separate.

Reviewed source is the complete [#514 comparison](https://github.com/groupi-app/groupi/compare/2876879eabb408c45633f1ae6147391aacd57fdf...37992d36eb2b5c33a745509d4abc25806af81b2f), 142 paths.
The actual integrated replacement is [PR #531](https://github.com/groupi-app/groupi/pull/531)
targeting `test`, checked at `9ce79409796ab4ed9a73ec627dfc1be0dd3c6335`.
It was open at the checkpoint. Ticket branches are implementation evidence.
A replacement counts as landed when the independently reviewed PR is
verified on `test`. The [operations guide](staging-operations.md) records
the child evidence and remaining acceptance.

| Original issue | Replacement and owner                                                                                                                 | Evidence still required                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #502           | Product PR for shared draft guard, editor replay, confirmation and focus                                                              | Reproduce default WebKit issue and exercise four editors through default and fallback paths                                                                     |
| #503           | Product PR for shared derived foregrounds, web CSS/tokens and mobile presentation                                                     | Rendered contrast in both home sections, bundled and custom themes, saved backgrounds retained                                                                  |
| #504           | Product PR for shared username rules, availability and write-time uniqueness                                                          | Mounted forms, race and unchanged-name coverage across public operations                                                                                        |
| #505           | Fixture PR adapting login route, origin proof, email interception and auth helpers for local execution                                | Authentic primary and fallback sessions, negative target tests, no production test auth                                                                         |
| #506           | Journey PR for keyboard sign-in, onboarding, complete Event creation and Group targets, persistence and role redirects                | Complete fresh Chromium, Firefox and WebKit suites after #510                                                                                                   |
| #507           | Expo PR for configured owner, environment mapping, validation and EAS workflows                                                       | Hosted CI and signed iOS and Android preview metadata/routing                                                                                                   |
| #508           | Ownership PR adapting fixture retirement, session cleanup and group cascades                                                          | Partial setup, repeat retirement, shared records preserved, cancellation and durable sanitized receipts                                                         |
| #509           | Independent historical audit and reviewed disposition                                                                                 | Revalidate private evidence for all 20 rows. Historical audit found 1 attributable and 19 ambiguous, zero removed. Separate authorization required for deletion |
| #510           | Local proof lifecycle replaces disposable cloud provider and worker                                                                   | Linux proof sequence, quota/runtime metrics and containment on interruption                                                                                     |
| #511           | Capture PR retaining the four delivery seams, adapted for local runtime                                                               | Block outbound traffic and verify local capture during retry and scheduled work (#519)                                                                          |
| #512           | Readiness/trigger and reporting PRs (#522, #524–#527), keeping trusted inventory, outcome replay, deduplication and late-event safety | Exact alias/immutable preview binding and hosted results, protected provenance and rejection of forged artifacts                                                |
| #513           | Qualification and promotion PRs (#527–#529) for exact prospective main tree, fresh verification and owner emergency approval          | Protected rehearsal, trusted records, ten qualifying revisions and owner activation                                                                             |

The Better Auth create trigger validator correction (`64bcf5a1`) and its
regression test are a separate extraction alongside #505. Verify hosted Convex
codegen and a real create trigger, even if local tests pass. Preserve the
staging alias manifest fixes from `37992d36` under #522/#524. Validate both
build entry points, reject unrelated preview events and replay the recorded
revision even when the branch advances. Dedicated preview flags and cloud
provisioning are retirement candidates under #530 after replacement proof.

The [reference review](https://github.com/groupi-app/groupi/pull/514#issuecomment-7756477469)
reported 14 findings resolved on #514, with no formal review or inline comments
at the inventory snapshot. Recheck those resolutions in each replacement.
#510/#530 inherit preflight before reservation and expired-deployment sweep as
recovery requirements, and #510/#527 inherit candidate isolation from trusted
credentials and state. #512 inherits failed/pending replay, replay after ref
advances, preserved product failure on cancellation, and trusted test
inventory checked against process exit. #511 inherits fail-closed delivery.
#507 inherits configured owner and destination and rejection of whitespace-only
app URLs. #508 inherits active-resource exclusions, group member counts and
bounded verification cleanup. #504 inherits whitespace normalization and
mobile contrast. #502 inherits correct inline Back replay.

The PR records 25 successful hosted checks at the reference SHA and 54 focused
workflow/build/readiness tests. It also records the historical staging event
replay against its original manifest and rejection against a newer SHA, plus
exclusion of an ordinary branch preview. These are reference results only.
Hosted create-trigger acceptance, actual staging read-only smoke, hosted
replay and protected rehearsal remain open. Live delivery,
device and VoiceOver walkthroughs are deferred. See the [staging rollout](staging-reliability-plan.md)
for phase exits and recovery.

Carry each original changeset verbatim once in its owning product PR
(`steady-drafts-stay` #502, `quiet-themes-read` #503,
`clear-username-choices` #504). Check the branch and release history for prior
landing before adding any duplicate. No changeset is introduced by this inventory.

The pinned comparison has 86 paths with identical blobs in #531, 32 with
different blobs, 23 present in #514 and absent from #531, and one path
deleted by #514. The three original changesets are identical in #531.
Each changed path below is assigned to a disposition. The isolated suite
and trusted qualification replace observation, while the protected
promotion scripts and runbook replace the former promotion workers.
Missing cloud lifecycle, sandbox, provider, worker and disposable preview
documentation are retained on the pinned #514 ref. Linux proof covers
the local replacement. Inventory and safe retirement of any active cloud
automation remain #530 work. Approved skips and one-off emergency scripts
are superseded by the failure-classification and protected promotion policy.
Hosted approval and rejection remain open.

The [full isolated browser run](https://github.com/groupi-app/groupi/actions/runs/49929369843)
tested prospective merge `97caa0ee` for head `9ce79409`. All 189 cases
passed on their first attempt across Chromium, Firefox and WebKit. The
[opt-in Linux series](https://github.com/groupi-app/groupi/actions/runs/49881274619)
on `5e683710` passed the Chromium and desktop feasibility series and the
application failure, backend failure and cancellation drills. Use the
[operations guide](staging-operations.md) for the remaining acceptance.
Both runs contribute zero staging qualifications.

[#514](https://github.com/groupi-app/groupi/pull/514) was open and marked
ready for review at the checkpoint. Keep it and its branch as the reference
while replacements are reconciled.
When all rows have linked disposition and relevant evidence, the maintainer
can mark the PR superseded, remove its closing intent and close it while keeping
the branch and review history. Keep ordinary developer previews. Under #530,
inventory provider resources and credentials separately and verify replacement
proof and safe shutdown before retiring old automation. Deleting resources,
revoking keys and removing historical staging rows require owner authorization.

## File-by-file check

Every path in the pinned comparison is listed below. Group labels refer to
the replacement owner or retirement decision above. Shared files carry
multiple owners where required. Paths without a status have identical blobs
in the two pinned revisions.

### #504 approved changeset

- `.changeset/clear-username-choices.md`

### #503 approved changeset

- `.changeset/quiet-themes-read.md`

### #502 approved changeset

- `.changeset/steady-drafts-stay.md`

### #512 / #524 / #527 observation and trusted reporting

- `.github/workflows/browser-observation-worker.yml` (absent in #531)
- `.github/workflows/browser-observation.yml` (absent in #531)
- `scripts/browser-verification/observation.mjs` (absent in #531)
- `scripts/browser-verification/observation.test.mjs` (absent in #531)
- `scripts/browser-verification/observe.mjs` (absent in #531)
- `scripts/browser-verification/observe.test.mjs` (absent in #531)

### #513 / #529 promotion

The protected promotion runbook and policy own the replacement. Hosted
queue admission, emergency approval and rejection still require evidence.

- `.github/workflows/browser-promotion-worker.yml` (absent in #531)
- `.github/workflows/browser-promotion.yml` (absent in #531)
- `docs/browser-promotion.md` (changed in #531)
- `scripts/browser-verification/check-promotion.mjs` (absent in #531)
- `scripts/browser-verification/promotion.mjs` (absent in #531)
- `scripts/browser-verification/promotion.test.mjs` (absent in #531)
- `scripts/browser-verification/record-promotion-emergency.mjs` (absent in #531)

### #505 / #510 / #516 workflow and Playwright configuration

The standard workflow separates hosted smoke and isolated browser execution.
The isolated suite has its own Playwright configuration and independent
partitions, with merged receipts validating the expected case inventory.

- `.github/workflows/e2e.yml` (changed in #531)
- `packages/web/e2e/playwright.config.ts` (changed in #531)

### #507 Expo configuration and workflows

- `.github/workflows/mobile-release.yml`
- `docs/mobile-release.md`
- `packages/mobile/.eas/workflows/production-acceptance.yml`
- `packages/mobile/.eas/workflows/production-e2e.yml`
- `packages/mobile/.eas/workflows/release-internal.yml`
- `packages/mobile/.eas/workflows/signed-preview.yml`
- `packages/mobile/__tests__/app-config.test.ts`
- `packages/mobile/app.config.ts`
- `packages/mobile/scripts/validate-release-config.mjs`

### #505 / #508 / #511 shared schema, declarations and scheduled work

Generated declarations follow the integrated modules. The schema and cron
blobs match the reference. Delivery tests exercise the same capture seams
with integrated fixture changes.

- `convex/_generated/api.d.ts` (changed in #531)
- `convex/crons.ts`
- `convex/schema.ts`

### #511 delivery capture and isolation

- `convex/addons/automations/internalActions.ts`
- `convex/deliveryCapture/adapter.ts`
- `convex/deliveryCapture/config.ts`
- `convex/deliveryCapture/contracts.ts`
- `convex/deliveryCapture/model.ts`
- `convex/deliveryCapture/mutations.ts`
- `convex/deliveryCapture/queries.ts`
- `convex/discord/actions.ts`
- `convex/discord/userApi.ts`
- `convex/discordActivity/http.ts`
- `convex/discordInteractions/http.ts`
- `convex/discordInteractions/webhook.ts`
- `convex/email.ts`
- `convex/groupAnnouncements/eventMailActions.ts`
- `convex/groupApplications/decisionActions.ts`
- `convex/groupDiscord/provider.ts`
- `convex/invites/actions.ts`
- `convex/notifications/actions.ts`
- `convex/notifications/discordDm.ts`
- `convex/pushNotifications/actions.ts`
- `convex/tests/delivery-capture.test.ts` (changed in #531)

### #504 / #505 auth and independent create-validator extraction

The create validator correction and regression test are preserved. The
`9ce79409` adapter persisted padded usernames through the signup endpoint.
Follow-up `7c32433b` restores canonical validation and storage. Nine local
tests cover canonical signup, collisions, update and availability, sign-in,
rejected invalid input and legacy dotted sign-in. Hosted create-trigger
acceptance remains open. The source counts above describe `9ce79409`.

- `convex/auth.ts` (changed in #531)
- `convex/tests/auth-validator.test.ts`

### #509 historical audit

The retained audit adds sorted, anonymous per-row dispositions to the
aggregate report. Private evidence and any repair remain separately gated.

- `convex/e2e/historicalPresence.ts`
- `convex/e2e/historicalPresenceEvidence.ts`
- `convex/tests/historical-presence.test.ts`
- `docs/staging-historical-presence.md` (changed in #531)
- `scripts/browser-verification/historical-presence.mjs` (changed in #531)
- `scripts/browser-verification/historical-presence.test.mjs` (changed in #531)

### #505 / #508 fixture authentication and ownership

Local target gating, transient response classification and fixture ownership
replace the cloud-specific login setup. The local ownership marker expires
after one hour. The isolated run exercises login and receipt cleanup, with
runner-loss and any active cloud sweep still subject to operational proof.

- `convex/e2e/mutations.ts` (changed in #531)
- `convex/e2e/ownership.ts` (changed in #531)
- `convex/tests/e2e-fixtures.test.ts` (changed in #531)
- `packages/web/__tests__/e2e-auth-fixtures.test.ts` (changed in #531)
- `packages/web/__tests__/e2e-fixture-auth.test.ts` (changed in #531)
- `packages/web/__tests__/e2e-seeder-cleanup.test.ts` (changed in #531)
- `packages/web/app/api/auth/e2e-login/route.ts` (changed in #531)
- `packages/web/e2e/fixtures/base.fixture.ts`
- `packages/web/e2e/helpers/auth-helper.ts` (deleted in #514, also absent in #531)
- `packages/web/e2e/helpers/convex-seeder.ts` (changed in #531)
- `packages/web/e2e/helpers/fixture-auth.ts` (changed in #531)

### #508 ownership accounting and cascade retirement

- `convex/events/writes.ts`
- `convex/groups/cleanup.ts`
- `convex/groups/model.ts`
- `convex/lib/accountVerification.ts`
- `convex/lib/cascade.ts`
- `convex/posts/writes.ts`

### #504 usernames

Availability retains a rejected claim until the subscription observes it
and subsequently reports it available. The account mutation retains an
equivalent verification matcher locally, while fixture code uses the shared
matcher. Web onboarding waits for the authenticated route to be ready.

- `convex/tests/usernames.test.ts`
- `convex/users/mutations.ts` (changed in #531)
- `convex/users/profileRest.ts`
- `convex/users/queries.ts`
- `convex/users/usernames.ts`
- `packages/mobile/app/onboarding.tsx`
- `packages/mobile/src/components/navigation/group-auth-return.test.tsx`
- `packages/mobile/src/components/settings/username-forms.test.tsx` (changed in #531)
- `packages/mobile/src/components/settings/username-section.test.tsx`
- `packages/mobile/src/components/settings/username-section.tsx`
- `packages/shared/src/hooks/index.ts`
- `packages/shared/src/hooks/useUsernameAvailability.ts` (changed in #531)
- `packages/shared/src/utils/index.ts`
- `packages/shared/src/utils/username.ts`
- `packages/web/__tests__/account-settings-forms.test.tsx`
- `packages/web/app/(auth)/onboarding/onboarding-content.tsx` (changed in #531)
- `packages/web/app/(settings)/settings/components/account-form.tsx`
- `packages/web/app/(settings)/settings/components/confirm-account-settings.tsx`
- `packages/web/app/(settings)/settings/components/username-field.tsx`
- `packages/web/components/organisms/group-auth-return.test.tsx`
- `packages/web/features/authorization/hosted-onboarding.test.tsx` (changed in #531)

### #515 revised documentation

- `docs/adr/0014-isolated-authenticated-browser-verification.md` (changed in #531)
- `docs/staging-reliability-plan.md` (changed in #531)

### #515 readiness guide and historical reference retained

- `docs/disposable-browser-previews.md` (absent in #531)

### #508 native fixture retirement

- `packages/mobile/.maestro/scripts/cleanup-authenticated-fixture.js`

### #503 theme presentation

- `packages/mobile/src/theme/theme-presentation.test.ts`
- `packages/mobile/src/theme/theme-provider.tsx`
- `packages/shared/src/design/themes/presentation.test.ts`
- `packages/shared/src/design/themes/presentation.ts`
- `packages/web/e2e/specs/accessibility/theme-contrast.spec.ts`
- `packages/web/lib/theme-css.ts`
- `packages/web/lib/theme-presentation.test.ts`
- `packages/web/scripts/generate-tokens.ts`
- `packages/web/styles/_generated-tokens.css`

### #502 draft navigation and harnesses

The invite-list test waits for account settings readiness. The Group posts
test mock covers the responsive layout hook used by the integrated UI.

- `packages/web/components/organisms/inline-invite-list-editor.tsx`
- `packages/web/components/organisms/invite-lists-settings.tsx`
- `packages/web/e2e/history/README.md`
- `packages/web/e2e/history/run-components-browser.mjs`
- `packages/web/e2e/management-refinement/builder/run.mjs`
- `packages/web/e2e/post-controls/boundaries.tsx`
- `packages/web/e2e/post-controls/run.mjs`
- `packages/web/e2e/specs/invite-list-navigation.spec.ts` (changed in #531)
- `packages/web/features/addons/authoring/builder-page.tsx`
- `packages/web/features/discussion/composer.test.tsx`
- `packages/web/features/discussion/composer.tsx`
- `packages/web/features/group-posts/group-posts.test.tsx` (changed in #531)
- `packages/web/hooks/use-unsaved-editor-navigation.ts`
- `packages/web/lib/navigation-history.ts`

### #506 revised Playwright journeys

Shared-content tests wait for the active tab and the hydrated chooser.
Event creation uses the future-date helper and asserts persistence. Both
ran as part of the three-browser isolated suite.

- `packages/web/e2e/specs/accessibility/a11y.spec.ts`
- `packages/web/e2e/specs/auth/onboarding.spec.ts`
- `packages/web/e2e/specs/auth/sign-in.spec.ts`
- `packages/web/e2e/specs/content/shared-content.spec.ts` (changed in #531)
- `packages/web/e2e/specs/events/create-event.spec.ts` (changed in #531)

### #510 / #530 local lifecycle replacement and gated cloud retirement

- `scripts/browser-verification/Sandbox.Dockerfile` (absent in #531)
- `scripts/browser-verification/lifecycle.mjs` (absent in #531)
- `scripts/browser-verification/lifecycle.test.mjs` (absent in #531)
- `scripts/browser-verification/providers.mjs` (absent in #531)
- `scripts/browser-verification/providers.test.mjs` (absent in #531)
- `scripts/browser-verification/sandbox.mjs` (absent in #531)
- `scripts/browser-verification/sandbox.test.mjs` (absent in #531)
- `scripts/browser-verification/worker.mjs` (absent in #531)
- `scripts/browser-verification/worker.sh` (absent in #531)

### #512 / #521 exceptions and diagnostics

- `scripts/browser-verification/approved-skips.json` (absent in #531)

### #522 / #524 hosted readiness, build and trigger

The build supports the coordinated staging target. It
writes deployment and source identity to the staging manifest. Dedicated
disposable-preview build branching and its assertions are retired in source,
with active provider retirement owned by #530.

- `scripts/vercel-build.sh` (changed in #531)
- `scripts/verification-readiness.test.mjs` (changed in #531)
- `scripts/write-e2e-config.mjs` (changed in #531)
