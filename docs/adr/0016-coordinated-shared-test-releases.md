# Coordinate Shared TEST releases through GitHub Actions

Publishing the web app independently left Shared TEST serving features its
backend could not support. GitHub Actions will coordinate recurring Vercel
and Convex releases from one qualified `test` revision, including the first
catch-up release. Each release must preserve existing accounts and content,
remain compatible during the transition and verify both live identities
before reporting success.

## Approval policy

The owner must separately approve activation and the first deployment.
Once automatic releases are explicitly enabled, routine changes that pass
qualification can proceed automatically. Destructive migrations and
exceptional releases still require owner approval.

## Release controls

Run the controller from protected `main` so a candidate cannot change the
rules used to publish itself. Only protected publishing jobs may access
management credentials scoped to Shared TEST. Keep these credentials out
of candidate code, builds and tests. The controller has no production access.

The controller alone may move `test.groupi.gg` to a verified immutable
Vercel deployment after backend verification. Preserve production and
feature branch routing.

Reuse a component only when its inputs and configuration are provably
unchanged and the pair remains compatible. Record both deployed revisions
against the qualified commit. If proof is incomplete, rebuild or stop for
review.

Use existing managed services first. Persist release claims and locks
beyond runner lifetime. If a write has an uncertain outcome, block further
releases until the owner reconciles provider state. Bring any need for
additional infrastructure or cost back to the owner before provisioning.

## Qualification

Merge approval alone cannot publish a release. Verify comprehensive CI,
the rollout rehearsal and CLI results on the protected commit. Require
Chromium, Firefox and WebKit to pass. Run and report mobile Chrome and
mobile Safari as diagnostics. Investigate failures and block confirmed
regressions.

Require Windows and Linux CLI success. Only the owner may accept equivalent
local macOS checks for the same commit when hosted capacity prevented runner
allocation. Keep the cancellation visible. A test failure blocks release.
Allow one diagnostic retry for a verified infrastructure failure before
tests start. Retain every attempt.

Require ten consecutive distinct qualifying first-pass revisions under the
[qualification policy](../staging-qualification.md) before enabling automatic
releases. During that period the owner may approve individual verified
deployments. Preserve existing CI coverage. A retry or exception cannot
earn first-pass credit.

Supersede pending candidates when a newer protected revision arrives.
Once writes begin, preserve the lock and finish or reconcile the operation
before advancing. Recheck the branch before publishing any result as current.

## Recovery

Apply the [backend recovery policy](../staging-backend-recovery.md) for
the highest risk in the release. Retain the working frontend and prior
deployable backend with its build inputs. Expand the schema compatibly,
backfill separately and prove older clients have migrated before removing
old fields or endpoints.

For additive schema changes, reuse a verified database and file storage
backup at most 24 hours old. Take a fresh one immediately before migrations
or destructive changes. Verify restore capacity and at least seven days of
recovery coverage after release. If provider limits prevent this, hold for
owner review. Rehearse recovery, interrupted migrations, rollback and older
client compatibility with disposable synthetic data before the first release.

Automatically restore a compatible prior frontend when safe. Redeploy prior
backend code only for a confirmed function failure in a routine or additive
release after fresh proof that it supports current records and older clients.
Escalate interrupted migrations and uncertain outcomes. A persistent data
restore always requires separate owner approval and a plan to preserve or
reconcile writes made since the backup.

## Deployment and acceptance

Qualify the candidate and lock the rollout. Prepare and validate the
immutable frontend before any backend change so a build failure leaves
Shared TEST untouched. Recheck recovery prerequisites, deploy the compatible
backend and verify its identity and health. Verify the prepared frontend
against that backend before moving the alias.

Check both web targets in Chromium, Firefox and WebKit. Verify identities,
homepage, sign-in, authentication and passkey settings, Convex connectivity
and approved delivery settings. Load the bug report form, expect 403 from
both unauthorized direct routes and 400 with `invalid-submission-id` from
an empty JSON receipt lookup through the web proxy. These checks must
neither send a report nor change persistent data.

Keep the release pending until health and identity checks pass again five
minutes after initial acceptance. Investigate any regression before recording
success. Include a manual review of existing accounts, older mobile clients,
Group Events, authentication, bug reporting, screenshot processing and
scheduled jobs for the first release. Repeat relevant checks for later
high-risk releases.

## Operations

Run read-only HTTP monitoring every six hours. Use GitHub Actions and one
GitHub issue per incident to notify the owner. Update recurring incidents
with sanitized evidence and close them only after a complete recovery check.
Hold routine releases during outages, drift or uncertainty. Allow reviewed
corrective releases after reconciling any outstanding writes.

Give the owner pause, verified resume and manual release controls. Manual
releases retain every gate. During qualification, owner approval can release
an eligible protected push without changing its origin. Independently
dispatched releases do not count. After ten qualifying revisions the owner
reviews reliability, evidence and costs before deciding on automation.

Maintain the [operations runbook](../staging-operations.md) separately from
the [integration log](../agents/integration/current-status.md). See the
[Phase 4 plan](../shared-test-release-plan.md) for implementation and proof.

## Consequences

Keep routine Shared TEST probes read-only. Use disposable environments for
authenticated journeys and automated tests that create or delete data.
Persistent changes or external delivery during acceptance require separate
owner authorization.
Keep the [rollout coordinator](../staging-rollout.md) inactive until its
provider controls and recovery procedure have been independently reviewed.
