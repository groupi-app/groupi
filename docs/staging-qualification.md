# Staging qualification report

Once installed on the default branch, the read-only GitHub workflow publishes an advisory summary on the Actions run.
It joins the isolated suite and Comprehensive Test Suite from same-repository
pushes to `test`, resolves the commit tree from GitHub, and shows each retained
browser attempt, separate mobile and visual observations, and public deployment
identity where available. When CI finishes after the suite, its completion
produces the updated advisory view. Reports describe their own source revision
and whether it matched the staging head at observation time.

The reporter runs from the default branch. It does not check out candidate code,
extract candidate archives into a workspace, or grant write permissions. It
bounds browser receipt reads and omits unsafe fields from summaries. Candidate
receipts and publicly served deployment identities are diagnostic claims.
Independent cleanup, isolation, capture, deployment, configuration, and smoke
results are required to count a staging revision. The observational workflow
leaves those checks unverified and the count at zero.

## Protected evidence contract

Use the [GitHub evidence trust decision](trusted-github-verification-evidence.md)
to establish a trusted observer and governed evidence ref first. Run this
command from an evidence checkout with independently pinned inputs and reviewed
tools.

```sh
node /path/to/reviewed/groupi/scripts/report-staging-qualification.mjs protected CONFIG COMMIT CHECKPOINT
```

`CONFIG` provides the expected `repositoryId`, `workflowId`, immutable `policy`
and `tests` IDs, current `currentRevision`, `operationalSince` and reviewed
browser exception policy in `exceptions`. Read the active staging head
independently when evaluating release status. Source `observation.source` is
the candidate tree ID. Each manifest is the combined report input. Its tree,
run, attempt and timestamp must agree with the ledger envelope. The protected
writer must use the same UTC second-precision `observedAt` string in both the
manifest and envelope.

Supply `CONFIG.expectedAttempts` from an independent inventory covering the
entire checkpoint, including reruns and excluded attempts. Each entry contains
exactly `runId`, `runAttempt`, `revision`, `tree`, `generation` and `kind`.
Order is immaterial. Missing, extra or mismatched attempts block the report.
Do not infer completeness from numeric gaps or derive this inventory from the
ledger. The reader cannot detect an omission shared by both sources.

Pin the reviewed policy independently. Each manifest's `exceptions` must
match the configuration structurally, including the `exceptions`,
`productCases` and `safetyCases` arrays. Older records missing these inputs
cannot qualify. Never backfill them from the current policy or reinterpret
earlier attempts after a policy change.

### Release eligibility

The protected evaluator accepts ledger records in `reports`, original UTF-8
manifest strings keyed by digest in `manifests`, the independent `checkpoint`
and the pinned config above. A summary labeled `protected` carries no credit.
The observer must verify the protected push and merged PR before recording
`kind: staging`. Owner approval of that push preserves its origin. A manual
dispatch uses `candidate`. Supply policy, inventory, independent observations
and owner approvals from outside the candidate execution boundary. Never use
a candidate-supplied config or checkpoint.

The comprehensive suite in `ci`, rollout rehearsal in `ci.rehearsal` and each
job in `ci.cli` require the same `revision`, a positive `runId`, `runAttempt: 1`,
`event: push`, `branch: test` and `status: success`. Require exactly one job per
`os` (windows, linux, macos) and numeric `node` (22, 24).

Keep a hosted macOS cancellation in the report. Only `reason: runner-capacity`
with `runnerAllocated: false` and `testsStarted: false` can use local proof.
After authenticating the owner's decision and equivalent local checks, pin
exactly one matching record in `CONFIG.capacityApprovals` with `revision`,
`tree`, `generation`, hosted `runId`, `runAttempt`, `os`, `node`,
`owner: TheiaSurette`, `ownerApproved: true` and `equivalentLocalResult: success`.
Retain the original decision and proof separately. This exception can satisfy
CI for release but cannot advance qualification.

Require all five browser projects and their independent case inventories.
Each ordered attempt needs confirmed cleanup, isolation and delivery capture.
Chromium, Firefox and WebKit must pass under the pinned policy. Review mobile
Chrome and Safari failures with `regressionConfirmed` on each affected attempt.
Record `visual` and review failures with `visualRegressionConfirmed`. Explicit
false resolves a diagnostic failure. Unknown outcomes hold release and
confirmed regressions reset the streak. A verified runner outage before tests
start requires `infrastructureConfirmed: true`, `testsStarted: false` and a
diagnostic runner-probe receipt with empty inventory and no process results.
Supply `jobSteps` from the independent GitHub job read. Require the failed
Docker check or successful “Record hosted Docker runner unavailable” step.
The workflow handles that failure, so `jobSucceeded` can be true. Only one
successful, safe `diagnosticOnly` retry may accompany the outage. It pauses
the streak and grants no release eligibility. Preserve every attempt and
every approved deferral.

### First-pass qualification

`latest.releaseEligible` describes the current protected push's pre-deployment
checks. It grants no publication authority.

Keep preflight observations outside the immutable final ledger. Supply
`CONFIG.preflight` with its own protected `reports`, `manifests`, `checkpoint`
and independent `expectedAttempts` under the same policy. Omit `hosted` from
preflight manifests. A passing preflight is pending and preserves the count.
Append the final manifest once to the final ledger. Retain both histories.
The evaluator joins by run and attempt, requires matching revision, tree and
generation in time order, and preserves failures and exceptions. A missing
hosted result in a final manifest still cannot qualify.

Credit also requires a verified automatic rollout, both smoke matrices and
independent monitoring.
The rollout coordinator currently returns an advisory result. A protected
observer must independently verify the deployed pair, reuse proofs and
configuration before recording a release. Never promote a rehearsal by
removing its advisory flag.

Bind `hosted.monitor`, immediate `hosted.smoke` (or `pair.smokeEvidence`) and
`pair.followUpEvidence` to the same `generation`, `webDeploymentId` and
`backendRevision`. Include observer timestamps in `checkedAt`. Each smoke
matrix must pass on the alias and immutable deployment in all three desktop
engines. Immediate smoke falls between pair verification and `pair.acceptedAt`.
The rollout's `acceptedAt` and `followUpAt` are epoch milliseconds at least
300,000 apart. Follow-up smoke starts no earlier than `followUpAt`. Verify
healthy monitoring on its first attempt after follow-up and by `observedAt`.

Count ten distinct consecutive first passes after `operationalSince`. Order
by generation and attempt. Safe supersession, proven pre-test outages and
approved exceptions pause the count. A retry under a new run ID still cannot
earn credit. Failures, missing cleanup or confirmed safety breaches reset the
streak. Exclude full component reuse, manual candidates, feasibility runs
and scheduled checks. Enforcement remains inactive at ten.

## Remaining hosted acceptance

The isolated suite has run on GitHub. Protected rollout and monitoring still need to run before
a real combined staging report can be validated. The protected writer and
independent result channel still require the proof in #527. After those
controls are operational, record a real elapsed time against the advisory
25-minute target, confirm history survives artifact expiry, and verify
rehearsal before considering activation. See the
[staging rollout guide](staging-rollout.md) for recovery.
