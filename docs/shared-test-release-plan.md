# Phase 4 implementation plan for Shared TEST

Restore a verified frontend and backend pair on `test.groupi.gg` and
`zany-rooster-824`, then qualify recurring GitHub Actions releases under
[ADR 0016](adr/0016-coordinated-shared-test-releases.md). This plan records
design decisions only. All hosted controls start disabled.

## Contents

- [Starting point](#starting-point)
- [Milestones](#milestones)
- [First release checklist](#first-release-checklist)
- [Operations and automation](#operations-and-automation)
- [Approval boundaries](#approval-boundaries)

## Starting point

During planning, the frontend reported `63a2278f` and the backend reported
`6e402f15`. Re-read both and the protected branch before selecting a release.
The old controller review for `9d93622d` supplies historical evidence only.
Keep the prior web deployment and prove the prior backend is redeployable.
The initial mismatch means neither component is automatically a safe rollback.

The [rollout](staging-rollout.md) and monitor have disposable rehearsals.
The existing coordinator changes the backend before preparing web. The
[hosted smoke suite](staging-hosted-smoke.md) covers signed-out behavior.
The [qualification report](staging-qualification.md) is advisory. A green
rehearsal supplies no live deployment or qualification evidence.

## Milestones

Estimates are engineering days for one implementer. Complete each milestone
before relying on it. Allow roughly 9–16 days through first acceptance,
excluding owner reviews, provider delays and time to accumulate ten releases.
Re-estimate after the feasibility review if existing services fall short.

### 1. Verify provider capabilities and ownership (1–2 days)

Map every GitHub, Vercel and Convex writer, including queued jobs and alias
rules. Verify the protected `main` controller can be installed without
triggering production deployment or package publication. Check sole-owner
approval, self-review, disabled bypass and protected source restrictions.
Preserve feature previews. Prove the controller can exclusively route the
TEST domain while candidate builds receive no management credentials.

Evaluate existing managed storage for atomic claims, exclusive locks and
durable history outside runners. Verify TEST-only publishing permissions,
backup limits, retention and restore headroom. A backup expiring seven days
after creation may fall short of seven days **after release**. Check actual
expiry against the planned release time. Record each capability, evidence,
cost and gap. Stop for an owner decision if a guarantee cannot be met.
No dedicated VM.

### 2. Implement protected release controls (3–5 days)

Extend the [coordinator](../scripts/staging-rollout.mjs) and
[adapter](../scripts/staging-rollout-adapter.mjs) behind disabled jobs.
Separate protected controller changes from candidate changes. Bind approval
to the repository, protected push, full SHA, tree, reviewed configuration,
target and run. Atomically claim the release once. Reject replay, stale refs,
wrong targets and unexpected writers. Retain the lock on uncertain writes.
Supersede queued work safely and reconcile any in-flight operation before
advancing. Record paired identities, attempts and outcomes durably.

Collect independent evidence using the [trust policy](trusted-github-verification-evidence.md).
Require comprehensive CI, rollout rehearsal, Windows and Linux CLI and both
macOS Node versions. Only a pre-allocation capacity cancellation may use
owner-approved equivalent local macOS proof on that exact commit. Preserve
the cancellation. Require all five browser results and verify isolation,
capture and cleanup. Chromium, Firefox and WebKit must pass. Investigate
mobile Chrome, mobile Safari and advisory layout failures. Block confirmed
regressions. Allow one diagnostic retry for confirmed infrastructure failure
before tests start. Retain adverse evidence and every skipped check.

Pass offline tests for duplicate dispatch, runner loss, stale approval,
concurrent merges, pause and resume, credential isolation, web build failure
before backend writes and alias drift. Confirm no candidate can grant itself
release authority. Independently review the controls before activation.

### 3. Prove recovery and acceptance in isolation (2–4 days)

Review the full deployed-to-candidate diff and apply the highest
[recovery risk](staging-backend-recovery.md). The initial schema adds two
tables and five indexes for rate limits and receipts. Exercise old records,
prior web and supported older mobile reads and writes with synthetic data.
Verify screenshot processing, receipt expiration and scheduled jobs. Use
compatible expansions, separate resumable backfills and later removal only
after proving client migration.

Rehearse provider recovery with disposable data, including interrupted
migration, writes after backup, alias failure and loss of a runner. Prove
that a prior frontend can be restored safely. Permit automatic backend code
rollback only for a confirmed routine or additive function failure with
fresh compatibility proof against current data and clients. Escalate other
failures. Never restore persistent data automatically.

Extend smoke coverage and test failure paths before using live probes.
Demonstrate that malformed probes stop before any mutation or delivery.
Prove outage detection, incident deduplication and recovery with a simulated
issue writer. Repeat on approved isolated infrastructure before activation.

### 4. Install operations and rehearse cutover (2–3 days)

Wire the protected monitor, reporting and owner controls described below.
Update the [operations runbook](staging-operations.md) with architecture,
normal releases, credential rotation and revocation, backup verification,
emergency pause, recovery and troubleshooting. Rehearse rejected and
successful releases with live publishing disabled. Verify that retries,
expired artifacts and out-of-order results cannot rewrite history.

Before cutover, demonstrate how to stop competing TEST alias assignments
and drain prior writers without disturbing production. Require independent
review of the final sources, recovery evidence and remaining provider gaps.

### 5. Accept the first release (1–2 days)

Use the checklist below after separate activation and release approvals.
Record dated, sanitized results in the [integration log](agents/integration/current-status.md).
The first release is complete when the pair passes acceptance and monitoring
is verified. Automatic releases remain disabled during qualification.

## First release checklist

1. Verify the protected push, approvals, CI and actual provider state.
   Acquire the lock and claim the release. Retain prior inputs and routing.
2. Prepare the immutable frontend without moving the alias. Reuse a deployed
   component only with proven source and configuration equivalence and
   compatibility. Record its actual revision. Stop if preparation fails.
3. Recheck the branch, deployment identity, backup and restore capacity.
   For expansion, require a database and storage backup at most 24 hours
   old. For migration or destructive work, take one immediately beforehand.
   Require seven days of recovery coverage and capacity above the conservative
   restore estimate. Retain a record of later writes for reconciliation.
4. Deploy the compatible backend. Verify identity and health, then test the
   prepared frontend against it. Move the alias only if its prior destination
   still matches. Verify the [hosted pair](staging-pair-verification.md).
5. On both web targets check homepage, sign-in, assets, session, Convex
   connectivity, auth, passkeys and delivery settings in all three desktop
   browsers. Load `/report-bug`. Expect 403 from unauthorized direct requests
   to `/bug-reports` and `/bug-reports/receipt`. POST empty JSON to
   `/api/bug-reports/receipt` and require 400 with `invalid-submission-id`.
   Never submit a Sentry report or look up a real receipt during this check.
6. Review existing account compatibility, Group Events, older mobile clients,
   authentication, screenshots and cron registration. Keep automated writes
   and authenticated journeys isolated. Record unverified behavior explicitly.
7. Repeat identity and health checks five minutes after initial acceptance.
   Recheck the protected ref and bindings before publishing success. On
   failure, preserve evidence, contain the affected component and apply the
   rehearsed recovery policy. Verify any recovered pair before resuming.

## Operations and automation

Every six hours run read-only HTTP checks against the last verified pair.
Skip active or unresolved rollouts without overwriting prior health. Retry a
confirmed gateway outage once. Use GitHub Actions notifications and a
separate restricted writer to maintain one issue per incident. Update
recurrences with sanitized run links and close only after a full passing
probe. Reconcile ambiguous issue writes before retrying.

Pause routine deployments for outages, drift or uncertain state. The owner
can pause, resume after verification or request a qualified manual release.
Reviewed corrective releases retain all gates and require reconciliation
of outstanding writes. Never interrupt a migration before a safe stop.

Start the count at zero once trusted verification works. Owner-approved
protected pushes may count. Require ten consecutive distinct first-pass
revisions with independent release, smoke and monitor evidence. Exclude
manual candidates, proof runs, scheduled checks, full reuse, exceptions
and retries. Pause for proven infrastructure outages or safe supersession.
Retain failures across reruns. Review reliability, elapsed times, cost and
recovery results with the owner before enabling routine automation.

## Approval boundaries

- Obtain approval for each remote change, including pushes, PRs, merges,
  protected settings, credentials, alias control, backups, hosted rehearsals,
  extra runs and issue-writing permissions. Keep the sole owner as approver.
- Separately authorize controller activation, the specific first release,
  monitoring and incident writes, then later automatic deployment. Destructive
  migrations and exceptional releases remain owner decisions.
- Require a separate reviewed plan and approval for persistent restores,
  including reconciliation of intervening writes. External delivery, live
  data changes during acceptance and cleanup require explicit authorization.
  Production changes and package publication are outside Phase 4.
