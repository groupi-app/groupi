# Staging operations and acceptance

Use this runbook for the planned Shared TEST rollout under
[ADR 0016](adr/0016-coordinated-shared-test-releases.md) and
[#582](https://github.com/groupi-app/groupi/issues/582). Record dated
evidence in the [integration log](agents/integration/current-status.md).

**Hosted publishing is disabled in this source.** The
[rollout workflow](../.github/workflows/staging-rollout.yml) rehearses
with fixtures on PRs targeting `test`, pushes to `test` and manual dispatch.
The [monitor workflow](../.github/workflows/staging-monitor.yml) schedules
fixture tests. Both protected jobs have false conditions and exit with
failure if simply enabled. The [qualification observer](../.github/workflows/staging-qualification.yml)
is advisory. A dispatch provides no hosted release, pause or recovery control.

## Contents

- [Prepare for activation](#prepare-for-activation)
- [Release a protected revision](#release-a-protected-revision)
- [Pause and recover](#pause-and-recover)
- [Monitor and investigate](#monitor-and-investigate)
- [Rotate or revoke credentials](#rotate-or-revoke-credentials)
- [Diagnose staging and retry](#diagnose-staging-and-retry)
- [Qualify and promote](#qualify-and-promote)
- [Provider inventory and cost](#provider-inventory-and-cost)
- [Historical acceptance checkpoint](#historical-acceptance-checkpoint)
- [Active PR protection](#active-pr-protection)
- [Child evidence at the checkpoint](#child-evidence-at-the-checkpoint)

## Prepare for activation

The following procedures require a reviewed hosted implementation. Until
then, withhold activation and escalate incidents to the owner. Independently
check for existing writers even when the protected jobs are disabled.

1. Review the [cutover plan](shared-test-release-plan.md). Verify protected
   `main` controls admission independently of candidate code. Check owner
   approval, replay rejection and effective permissions. Exclude production
   and publication triggers. Restrict TEST management credentials to protected
   publishing jobs and keep them out of builds, tests and candidate code.
2. Inventory automatic routing, queued jobs, integrations and human writers
   for both providers. Obtain approval before changing controls. Drain and
   fence competing writers, verify exclusive control of `test.groupi.gg` and
   the TEST backend, and preserve production and feature previews. The
   [branch exclusions](../vercel.json) alone cannot prove exclusivity.
3. Prove durable [release claims](staging-github-ledger.md), independent
   checkpoints, versioned [owner controls](staging-rollout.md#owner-controls)
   and mutual exclusion with [monitoring](staging-monitor.md). These are
   adapter contracts. The [release entry point](../scripts/staging-protected-release.mjs)
   binds an independently authenticated controller to the push, merge and
   approval. The [monitor entry point](../scripts/staging-protected-monitor.mjs)
   requires a separately authenticated scheduled run. Both must use the same
   [ledger transport](../scripts/staging-github-transport.mjs). No hosted
   caller supplies these identities, provider operations or credentials yet.
   Keep incident writes under a separate identity with a complete issue
   inventory and no write retries. Rehearse rejection, lost acknowledgements,
   interrupted migrations, prior-client compatibility and recovery with
   disposable synthetic data. Verify retention and cost before provisioning.
4. Obtain separate owner decisions for hosted changes and rehearsals,
   controller activation, the exact first deployment, monitoring, incident
   writes and eventual automation. Preserve each decision with its scope.
   Exceptional releases and destructive migrations always need owner review.

## Release a protected revision

1. Bind the protected `test` push, eligible merge, full SHA, tree, configuration,
   targets, approval and run to [independent evidence](trusted-github-verification-evidence.md).
   Require comprehensive CI, rollout rehearsal, Windows and Linux CLI and both
   macOS Node lanes. Only an owner may accept equivalent same-commit local
   macOS results after a capacity cancellation before allocation. Retain the
   cancellation. Require first-pass evidence for credit. Require Chromium,
   Firefox and WebKit to pass, inspect mobile Chrome and mobile Safari
   diagnostics and block confirmed regressions.
2. Confirm admission is unpaused, reconciled and healthy. Claim the current
   revision once under the exclusive lease. Supersede stale queued work.
   Inspect both live identities and the alias destination. Retain the working
   web deployment and reproducible prior backend inputs. Independently prove
   compatibility if the starting revisions differ.
3. Follow the [coordinator](../scripts/staging-rollout.mjs). Prepare and verify
   the immutable frontend before changing the backend. Reuse only with proven
   input and configuration equivalence and compatibility. Record actual
   revisions. Recheck the head, writers, target and recovery evidence before
   committing changes.
4. Apply the highest [backend risk](staging-backend-recovery.md) across the
   deployed-to-candidate diff. Expand compatibly, backfill separately and
   contract only after client migration. Verify the deployed backend identity
   and health, then run [immutable smoke](staging-hosted-smoke.md). Move the
   alias only if its prior destination still matches.
5. Verify the [pair](staging-pair-verification.md) and smoke both web targets
   in all three desktop browsers. Check sign-in, session, assets, Convex,
   passkeys, delivery settings and the bug report form. Require both direct
   unauthorized routes to return 403 and the empty receipt proxy request to
   return 400 with `invalid-submission-id`. Never submit a report.
6. Repeat identity and smoke checks after five minutes. For first acceptance,
   manually review existing accounts, older mobile clients, Group Events,
   authentication, bug reporting, screenshot processing and scheduled jobs.
   Repeat affected checks for risky releases. Keep authenticated automation
   isolated. Live writes and delivery require separate permission. Recheck
   recovery coverage and the protected head before reporting success. Confirm
   the terminal ledger record and both identities before advancing.

### Backup and quota hold

Verify database **and** file coverage for the prior revision. Expansion
allows a backup at most 24 hours old. For migration or destructive work,
create a candidate-specific backup in the locked pre-write step and check
within five minutes. Restart that step after interruption.

Compare actual expiry and count-based eviction with the latest planned
completion plus seven full days or any later recovery deadline. Seven days
from backup creation falls short when rollout takes time. Recalculate on
delay. Require free bytes strictly above a positive conservative restore
estimate including files and temporary space. Missing quota evidence,
insufficient capacity or a retention gap blocks rollout. Bring a verified
alternative and its cost to the owner before changing plans or resources.

## Pause and recover

1. Hold routine admission on outages, drift or uncertainty. For an emergency
   pause, require an authenticated owner decision and read back the changed
   control generation. Pause blocks even corrective admission. Let in-flight
   writes settle or reach a rehearsed safe migration stop. Preserve the lock.
2. After runner loss, conflict or an uncertain write, fence previous writers.
   Independently read protected history, outstanding operations, actual web
   and backend identities, alias, migration progress and intervening writes.
   A lost response may hide a successful commit. Never replay, delete a claim
   or release a hold based on elapsed time.
3. Preserve the working alias on build or backend failure. For a routing
   failure reconcile the destination and restore only a compatible retained
   frontend. Automatic backend code rollback requires a confirmed routine
   or additive function failure and fresh proof against current records and
   older clients. Escalate interrupted migrations and unknown effects.
   Persistent restore requires separate owner approval and a plan to
   preserve or reconcile every write since backup.
4. Verify both targets and backend again. Reconcile a held claim against
   the exact reviewed ledger tip with owner evidence. Confirm the terminal
   record independently. An unhealthy but reconciled, unpaused system admits
   only owner-reviewed corrective work with all release gates. If paused and
   unhealthy, escalate for reviewed recovery. Resume requires reconciliation,
   healthy monitoring, fresh live pair verification and owner authorization.
   Confirm the new generation. Resume cannot clear a claim or enable automation.

## Monitor and investigate

Once authorized, verify Actions notifications reach the owner and check
for a trusted GET-only result every six hours against the last verified
pair. A missed run or outstanding publication leaves health unverified.
Defer on a busy or uncertain lease or changed generation without overwriting
prior health. Investigate a persistent hold before the next rollout.

- For `public-unavailable`, inspect both origins. Only a confirmed 502, 503
  or 504 permits one full monitor retry. For `pair-unverified`, compare
  immutable identity, alias and backend binding immediately.
- For `configuration-drift`, compare reviewed auth, passkey and delivery
  settings. For `probe-incomplete`, inspect the failed stage and lease.
  Preserve sanitized run links and hold routine releases.
- Verify the [restricted incident writer](staging-monitor.md#incident-writer)
  maintains one open issue per reason and records each failed run once.
  Use comments for operator notes. Reconcile ambiguous writes against the
  bot, marker, body, state and health publication before retrying. Require a
  full passing probe and verified recovery updates before declaring health.

## Rotate or revoke credentials

Pause admission and inventory affected writers, dependents, scopes and
last use without recording values. Obtain approval for each replacement,
binding change and revocation. For suspected exposure, escalate immediately
for containment, fence affected jobs and reconcile any possible writes.

Provision a least-privilege TEST replacement through the protected store.
Keep monitor, incident and publisher permissions separate. Verify target
access and denial outside scope in an approved isolated rehearsal. Switch
the approved bindings, drain old consumers, revoke the old grant and verify
denial and replacement operation. If verification fails, remain paused and
escalate. Record sanitized evidence, recheck the pair and follow verified
resume. Exclude secrets, backup links and raw provider logs from reports.

## Diagnose staging and retry

- Start with the exact source SHA and run attempt. Inspect the protected
  rollout, isolated browser, qualification and monitor results. Use the
  [paired verification guide](staging-pair-verification.md) to compare provider
  deployment identities, web and backend revisions, binding, immutable URL
  and `test.groupi.gg`. Use the [hosted smoke guide](staging-hosted-smoke.md)
  for the read-only checks. A successful reachability probe establishes
  reachability only.
- For local browser failures, read per-browser attempted cases, sanitized
  receipt, isolation and retirement outcomes. Preserve the initial result
  and every subsequent attempt. Allow one diagnostic retry
  in fresh isolation for confirmed infrastructure failure before tests start
  on the same revision.
  Investigate ambiguous failures first. A recovered test is flaky. Missing
  isolation or cleanup evidence makes the attempt ineligible.
- For hosted failures, preserve actual provider state and follow
  [monitor triage](#monitor-and-investigate) or [rollout recovery](#pause-and-recover).
  Do not rerun a provider write to diagnose a failure.

## Qualify and promote

Use the [qualification policy](staging-qualification.md) and
[trusted evidence requirements](trusted-github-verification-evidence.md).
Count one entry per eligible staging revision with first-attempt desktop passes,
complete expected coverage, verified isolation and cleanup, no external
deliveries, standard CI and a verified hosted pair. Confirmed infrastructure
failure and safely superseded work with confirmed cleanup pause the streak.
Product failure, flake, unexpected skip, safety failure or uncertain cleanup
reset it. Diagnostic proofs, manual candidates, scheduled checks and #514
results contribute zero. Full reuse, exceptions and retries earn no credit.

Start at zero when trusted verification operates. During qualification,
obtain owner approval for each eligible push and preserve its automatic
origin. Independent manual dispatch still requires every gate. After ten
consecutive distinct first-pass revisions, review independent release,
smoke and monitor evidence, reliability, recovery and costs with the owner.
Require explicit automation approval before enabling routine releases.

Follow the [promotion runbook](protected-promotion-runbook.md) for the
protected rehearsal, explicit activation, exact prospective merge verification,
seven-day refresh, single-use infrastructure emergency, owner suspension
and restoration. Recheck live head and base, approval and staging evidence.
Keep the queue paused while changing protection. Read back effective rules
and rehearse admission and rejection after restoration. Production deployment,
CLI publication and store submission require their own authorization. Audit
default-branch provider integrations and release hooks before protected
rehearsal or activation. The GitHub default branch is `main`; install and
verify default-branch-dependent workflows through reviewed changes and prove
trusted dispatch and event delivery before relying on them.

## Provider inventory and cost

| Item                                                                                                              | Evidence and disposition                                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing Vercel staging project, immutable previews and staging alias                                             | Still needed. Confirm reviewed project ownership, alias writers, web configuration and deployment policy. Preserve ordinary developer previews.                                                                                                                                                                                         |
| Existing Convex staging deployment                                                                                | Still needed. Verify identity, recovery policy, retained code, usable backup and current plan headroom before a risky release.                                                                                                                                                                                                          |
| Disposable hosted previews and Convex deployments, obsolete provisioning, expiry/deletion workers and old ledgers | Candidate retirement only. The reference source retains their design. Inventory actual active deployments, workflows, scheduled deletion and ledgers independently before disabling anything. Live existence and ownership are unverified. Preserve review, dispositions and sanitized receipts under their applicable retention rules. |
| Credentials and grants                                                                                            | Inventory cloud management keys, provider integrations, bot/App grants, environment secrets and runner permissions as separate records. Capture owner, scope, last use and dependents without values. Authorize each revocation or removal separately after verifying replacement operation.                                            |
| Protected rollout, monitor and promotion state                                                                    | Hosted rollout and monitor jobs are disabled in source. Production gate and protected checkpoints need approved default-branch installation, provider binding, durable storage, owner verification and observed rehearsal. Keep candidate code outside credential and ledger write boundaries.                                          |

Target incremental recurring cost is $0. Billed usage and remaining quota
were unavailable at this checkpoint. Before approving rollout, record actual
GitHub billed runner minutes and artifact storage, Vercel builds and previews,
Convex compute, storage and backup limits, and EAS build quota on the existing
plans. Include measurements from representative clean and failed runs, current
usage, billing period, remaining headroom and expected monthly burn. The
$20–30 monthly contingency requires explicit owner approval. Avoid new
resources or plan changes during this review.

The [historical presence record](staging-historical-presence.md) preserves
the prior aggregate disposition of one attributable and 19 ambiguous rows.
Current private evidence needs independent read-only revalidation. Any repair
requires separate authorization. Keep live Discord, live external email and
push, physical-device and VoiceOver acceptance deferred.

## Historical acceptance checkpoint

[#530](https://github.com/groupi-app/groupi/issues/530) records operational
acceptance for [#501](https://github.com/groupi-app/groupi/issues/501).
On December 16, 2026, [PR #531](https://github.com/groupi-app/groupi/pull/531)
was open against `test` at `9ce79409796ab4ed9a73ec627dfc1be0dd3c6335`.
GitHub reported `CLEAN` and the required [`Test Summary`](https://github.com/groupi-app/groupi/actions/runs/49929369794/job/153895189110)
passed at that revision. Read back the actual PR head and hosted evidence
before each decision.

The [isolated browser run](https://github.com/groupi-app/groupi/actions/runs/49929369843)
tested prospective merge `97caa0ee` and passed all 189 Chromium, Firefox and
WebKit cases on their first attempt. The earlier
[opt-in Linux proof](https://github.com/groupi-app/groupi/actions/runs/49881274619)
on `5e683710` passed the Chromium and desktop feasibility series and the
application failure, backend failure and cancellation drills. Both are
premerge evidence. The qualification count was zero at this checkpoint.

| Milestone                 | Decision and next evidence                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Implementation complete   | Open. Integration sources exist. Finish review of the [migration inventory](staging-reconciliation.md), pass applicable CI on the final revision and verify landing on `test`.                    |
| Staging ready             | Open. Confirm the final revision and complete signed Expo previews, coordinated provider rollout, exact hosted pair and read-only smoke, monitoring, trusted reporting and demonstrated recovery. |
| Release enforcement ready | Open. Start qualification at zero when trusted combined verification is operational. Require ten distinct consecutive qualifying staging revisions and a protected rehearsal.                     |
| Initiative complete       | Open. Require owner-approved effective enforcement, demonstrated rejection and recovery, historical dispositions and separately authorized retirement backed by replacement evidence.             |

## Active PR protection

The [ordinary PR protection rules](solo-maintainer-pr-protection.md) were
recorded as active on `test` and `main`. Both require PRs, resolved conversations, an
up-to-date branch and GitHub Actions `Test Summary`. The `main` ruleset
also requires `Check for changeset`. Both require zero separate approvals,
block force pushes and deletions, and have empty bypass lists. Repository
auto-merge is disabled. Before and after settings snapshots are held
privately. Hosted rejection cases and a separate protected scratch rehearsal
remain pending after the local policy simulation. Production promotion
enforcement remains a separate acceptance milestone.

## Child evidence at the checkpoint

The short SHAs identify implementation or offline rehearsal evidence. Hosted
runs are linked where available and their conclusions must be rechecked live.

| Child                                                   | Source or observed evidence                                                                     | Outstanding acceptance                                                                                                                                   |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#502](https://github.com/groupi-app/groupi/issues/502) | `052a7e42`, draft guard                                                                         | Original WebKit reproduction and integrated default/fallback four-editor proof                                                                           |
| [#503](https://github.com/groupi-app/groupi/issues/503) | `0501f11e`, theme derivation and tests                                                          | Rendered browser, bundled/custom scheme and saved preference evidence                                                                                    |
| [#504](https://github.com/groupi-app/groupi/issues/504) | `50b0c59a`, shared username rules                                                               | Reviewed integrated mounted forms and public write/race evidence                                                                                         |
| [#505](https://github.com/groupi-app/groupi/issues/505) | `dce0d860`, isolated fixture targets                                                            | Primary/fallback identity on Linux and hosted create-validator regression                                                                                |
| [#506](https://github.com/groupi-app/groupi/issues/506) | `7c333ebd`, updated journeys                                                                    | Covered by the recorded premerge desktop suite where selected. Verify the final revision.                                                                |
| [#507](https://github.com/groupi-app/groupi/issues/507) | `d5e01395`, Expo validator                                                                      | Hosted CI and signed iOS/Android preview metadata and routing                                                                                            |
| [#508](https://github.com/groupi-app/groupi/issues/508) | `92ccc4bc`, scoped ownership                                                                    | Runner cancellation and loss, repeated retirement, survivor and receipt evidence                                                                         |
| [#509](https://github.com/groupi-app/groupi/issues/509) | `b16ad312`, [historical presence audit](staging-historical-presence.md)                         | Revalidate all 20 records and obtain separate approval for any repair                                                                                    |
| [#510](https://github.com/groupi-app/groupi/issues/510) | `e584ec89`, [Linux proof run](https://github.com/groupi-app/groupi/actions/runs/49719000690)    | Review runtime, disk and cost measurements, and complete operational runner-loss and recovery evidence. The opt-in Linux series and three drills passed. |
| [#511](https://github.com/groupi-app/groupi/issues/511) | `8df8e890`, four-channel capture                                                                | Integrated isolation and scheduled/retry capture on hosted Linux                                                                                         |
| [#512](https://github.com/groupi-app/groupi/issues/512) | `87a4ef9c`, combined reporting                                                                  | Authoritative hosted results, trusted retention and qualification at zero                                                                                |
| [#513](https://github.com/groupi-app/groupi/issues/513) | `2d7dec9a`, local policy rehearsal                                                              | Protected real admissions/rejections, ten revisions, owner activation and restoration                                                                    |
| [#515](https://github.com/groupi-app/groupi/issues/515) | `e65bfd4f`, [reconciliation](staging-reconciliation.md)                                         | Local auth normalization fix `7c32433b` passed focused tests. Verify final CI, hosted create trigger and landing on `test`.                              |
| [#516](https://github.com/groupi-app/groupi/issues/516) | `54e16645`, [desktop matrix run](https://github.com/groupi-app/groupi/actions/runs/49719000773) | All 189 first-attempt cases passed in the premerge run. Verify final-revision coverage and retained evidence.                                            |
| [#517](https://github.com/groupi-app/groupi/issues/517) | `b744420d`, Event/Group/guest journeys                                                          | Integrated desktop permission, role and expiry evidence                                                                                                  |
| [#518](https://github.com/groupi-app/groupi/issues/518) | `664b18be`, multi-session tests                                                                 | Desktop live updates, races, revocation and reconnect evidence                                                                                           |
| [#519](https://github.com/groupi-app/groupi/issues/519) | `c9499cc3`, capture journey tests                                                               | Real local-stack all-channel capture and retry results                                                                                                   |
| [#520](https://github.com/groupi-app/groupi/issues/520) | `51c4bc9b`, advisory visual checks                                                              | Reviewed baselines and observed desktop/narrow emulation reliability                                                                                     |
| [#521](https://github.com/groupi-app/groupi/issues/521) | `af410710`, classification and flake automation                                                 | Trusted issue-writing validation, real sanitized diagnostics and retention                                                                               |
| [#522](https://github.com/groupi-app/groupi/issues/522) | `5342fd39`, identity checker                                                                    | Actual immutable deployment, alias, backend revision and routing evidence                                                                                |
| [#523](https://github.com/groupi-app/groupi/issues/523) | `2745c53d`, recovery preflight                                                                  | Verified backup/quota and controlled compatible recovery                                                                                                 |
| [#524](https://github.com/groupi-app/groupi/issues/524) | `5116b2e7`, rollout coordinator                                                                 | Provider wiring, protected durable leases and hosted rollout/recovery                                                                                    |
| [#525](https://github.com/groupi-app/groupi/issues/525) | `c4c187e2`, read-only smoke                                                                     | Three browser results on the actual immutable and alias targets                                                                                          |
| [#526](https://github.com/groupi-app/groupi/issues/526) | `c9ec84c7`, monitor rehearsal                                                                   | Enabled trusted schedule and observed incident deduplication/recovery                                                                                    |
| [#527](https://github.com/groupi-app/groupi/issues/527) | `122024fe`, protected checkpoint reader                                                         | Hosted provenance, retention, permissions and forged-result rejection                                                                                    |
| [#528](https://github.com/groupi-app/groupi/issues/528) | `7897ccb9`, [PR rules plan](solo-maintainer-pr-protection.md)                                   | Effective settings verified on both branches. Observe a zero-approval merge and hosted rejection cases.                                                  |
| [#529](https://github.com/groupi-app/groupi/issues/529) | `77e912d3`, prospective queue binding                                                           | Trusted hosted dispatch, exact head/base refresh and protected queue outcomes                                                                            |
| [#530](https://github.com/groupi-app/groupi/issues/530) | This guide and migration inventory                                                              | Provider and owner evidence, verified recovery, retirement and initiative acceptance                                                                     |
