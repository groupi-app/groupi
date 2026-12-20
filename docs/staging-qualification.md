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

The combined input includes the immutable source revision and tree, staging
generation, run and attempt, observation and start times, revision-bound CI
result and expected browser inventory from the independent harness. The browser
entries wrap the diagnostic receipts in ordered attempts with independent job,
cleanup, isolation, delivery capture and infrastructure observations. The
protected observer must obtain these outside the candidate execution boundary.
Use explicit `false` for confirmed isolation or delivery capture breaches.
Omit these fields when the outcome is unknown. A confirmed breach resets the
streak even if the run is superseded or the runner is unavailable.
For hosted results, wrap the verified rollout pair, monitor result and smoke
matrix in `hosted`. Bind monitor and smoke to the same rollout generation, web
deployment ID and backend revision and include their check times. Whether supplied separately or embedded
in `pair.smokeEvidence`, smoke must carry `generation`, `webDeploymentId`,
`backendRevision` and `checkedAt` within the observation window. For a deployed component, the protected report requires exact revision and tree
identity or the rollout's verified component and configuration equivalence. A
rollout that reuses both components is excluded from the streak. Documentation-only reuse, manual candidates,
proof runs, and scheduled checks are excluded from the streak.

The reader restores manifest bytes and verifies the checkpoint before
evaluating results. The evaluator counts ten distinct consecutive first-pass
staging revisions, pauses for independently confirmed infrastructure failures
or safely superseded work, and retains adverse observations across reruns.
The evaluator orders observations by generation and then attempt so late arrivals affect only their chronological position. Older results cannot install current readiness. Enforcement
remains inactive. The count and current readiness are separate from rehearsal
and authorization.

## Remaining hosted acceptance

The isolated suite has run on GitHub. Protected rollout and monitoring still need to run before
a real combined staging report can be validated. The protected writer and
independent result channel still require the proof in #527. After those
controls are operational, record a real elapsed time against the advisory
25-minute target, confirm history survives artifact expiry, and verify
rehearsal before considering activation. See the
[staging rollout guide](staging-rollout.md) for recovery.
