# Staging operations and acceptance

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
premerge evidence. The qualification count remains zero.

| Milestone                 | Decision and next evidence                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Implementation complete   | Open. Integration sources exist. Finish review of the [migration inventory](staging-reconciliation.md), pass applicable CI on the final revision and verify landing on `test`.                    |
| Staging ready             | Open. Confirm the final revision and complete signed Expo previews, coordinated provider rollout, exact hosted pair and read-only smoke, monitoring, trusted reporting and demonstrated recovery. |
| Release enforcement ready | Open. Start qualification at zero when trusted combined verification is operational. Require ten distinct consecutive qualifying staging revisions and a protected rehearsal.                     |
| Initiative complete       | Open. Require owner-approved effective enforcement, demonstrated rejection and recovery, historical dispositions and separately authorized retirement backed by replacement evidence.             |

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
  and both diagnostic test retries. Retry a confirmed infrastructure failure
  once in a fresh isolated environment tied to the same immutable revision.
  Investigate ambiguous failures first. A recovered test is flaky. Missing
  isolation or cleanup evidence makes the attempt ineligible.
- For hosted failures, record the candidate and actual provider state and
  mark staging unhealthy. Try one bounded retry for confirmed transient
  infrastructure failure. Link subsequent observations to the same incident
  until independently verified recovery. Monitor every six hours once enabled.
- For a failed or interrupted rollout, follow [coordinated rollout](staging-rollout.md)
  and [backend recovery](staging-backend-recovery.md). Stop on backend failure,
  preserve the last working frontend on build failure, and reconcile the
  lease and actual deployments after runner loss. Contain a wrong alias or
  binding. Restore code only with current record and older-client compatibility
  evidence. Escalate uncertain or migration failures for reviewed recovery.
  A data restore requires a separate reviewed decision. Reverify both hosted
  targets and the backend before clearing the incident.

Read-only GitHub inspection from this repository:

```bash
gh pr view 531 --json state,headRefOid,baseRefName,url
gh pr checks 531 --json name,state,link
```

## Qualify and promote

Use the [qualification policy](staging-qualification.md) and
[trusted evidence requirements](trusted-github-verification-evidence.md).
Count one entry per eligible staging revision with first-attempt desktop passes,
complete expected coverage, verified isolation and cleanup, no external
deliveries, standard CI and a verified hosted pair. Confirmed infrastructure
failure and safely superseded work with confirmed cleanup pause the streak.
Product failure, flake, unexpected skip, safety failure or uncertain cleanup
reset it. Diagnostic proofs, manual candidates, scheduled checks and #514
results contribute zero.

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

## Active PR protection

The [ordinary PR protection rules](solo-maintainer-pr-protection.md) are
active on `test` and `main`. Both require PRs, resolved conversations, an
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
