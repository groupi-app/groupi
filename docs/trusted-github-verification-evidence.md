# GitHub evidence trust decision

[#527](https://github.com/groupi-app/groupi/issues/527) remains open. GitHub Free can support an independent observational report for this public organization repository. The current configuration does not establish a protected release admission decision or durable authoritative history. Keep enforcement disabled and keep the qualification count at zero pending the hosted proof.

## Hosted snapshot

Read-only GitHub API checks on December 18, 2026 at 17:28 UTC found the following.

- The public repository belongs to a GitHub Free organization. The default branch is `main`.
- Rulesets 13887660 and 13887664 require pull requests, resolved threads and an up-to-date Test Summary from GitHub Actions (App 15368). `main` additionally requires Check for changeset. Both block deletion and non-fast-forward changes with empty bypass lists. Neither requires an approving reviewer, Code Owner, last-push approval, a specific workflow or a merge queue. Classic branch protection returned 404. No governed evidence ref was identified.
- Actions allows all actions, optional SHA pinning, default read permissions and PR approval. Check each job's actual permissions separately. Preview and Production have empty protection lists and no deployment branch policies.
- Artifact retention and the reported maximum are 90 days. The 446 unexpired artifacts totaled 63,057,709 bytes with 257 retained for seven days, 145 for fourteen and 44 for ninety. The 19 caches used 10,644,856,776 bytes.
- December organization usage showed 13,123 Linux, 1,742 Windows and 1,518 macOS minutes at $0 net. The last usage record at 00:15:09 UTC on December 18 predates the merge. Storage headroom and incremental cost remain unknown.
- [Isolated verification](https://github.com/groupi-app/groupi/actions/runs/50343044169) used 5,092 aggregate browser job seconds plus 28 seconds for retry eligibility and produced 15,782 bytes of receipts. [Advisory checks](https://github.com/groupi-app/groupi/actions/runs/50343044170) used 696 job seconds with three artifacts totaling 1,858 bytes. Parallel job durations do not measure wall time or billed minutes.

The merge queue and repository rulesets are available for public organization repositories. GitHub supports binding a required status to an expected App, which identifies the App and does not pin a specific Actions workflow. A same-App job name is insufficient as the release trust boundary. GitHub documents centrally enforced ruleset workflows under Enterprise Cloud. Availability of the equivalent rule on this Free organization has not been demonstrated. [Merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue), [available rules](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets), [centrally enforced workflows](https://docs.github.com/en/enterprise-cloud%40latest/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets).

Standard runners are free for public repositories. Artifact storage and cache usage need separate tracking. Apply seven-day passing and fourteen-day failing diagnostic retention when the suite is operational and measure the complete matrix before budgeting or increasing frequency. Workflow results and artifacts remain retention-bound. [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions), [retention settings](https://docs.github.com/en/organizations/managing-organization-settings/configuring-the-retention-period-for-github-actions-artifacts-and-logs-in-your-organization).

## Trust boundary and minimum deployment

1. Run candidate install and execution in disposable unprivileged compute with explicit minimal token permissions, no environment or inherited secrets, no writable credentials, no shared caches with trusted jobs and a controlled network boundary. Treat candidate reports and metadata as untrusted data. Running a trusted test harness in the candidate's writable execution environment allows the candidate to interfere with it. Prove that the browser driver and its result channel sit outside that boundary before qualifying a result.
2. For observation on Free, run the validator from reviewed default-branch code using separate jobs and credentials. A default-branch `workflow_run` workflow can retrieve run metadata with read permissions. Pin the repository, workflow identity, event, source and attempts against independently established expectations. Treat artifact uploads as diagnostics. Use fixed-format and size-bounded data parsing, skip shared cache restores, and keep candidate checkout and execution out of the validator. Compare independent browser observations, GitHub attempt metadata and independent cleanup and hosted deployment receipts. The default-branch trigger alone establishes neither producer integrity nor durable authorization. [Workflow event and security guidance](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run).
3. Write sanitized manifests to a dedicated Git ref with deletion and force-push blocked and updates restricted to the trusted writer. Use a dedicated installation identity if a repository-scoped Actions token cannot independently constrain who writes that ref. Bind each record to repository, workflow, run and attempt IDs, immutable candidate tree, verifier, policy and test SHAs, expected and observed browser inventory and outcomes, deployment IDs and revisions, exceptions and expiry, timestamps and independently retrieved cleanup receipts. Retain the manifest bytes alongside their digest. Serialize writers using a conditional fast-forward update against the previous trusted commit. On conflict, fetch and verify current history, retry the same bytes idempotently, and fail on a conflicting attempt. Recover using an independently pinned checkpoint. Confirm durability by retrieving records after diagnostic artifacts expire. GitHub ref protections and trusted writer authorization would require an approved rehearsal.
4. If the existing plan cannot bind admission to a protected workflow, the minimum automated fallback is a dedicated GitHub App status identity whose credentials are available only to the independent validator and writer. Require the App's status for the actual merge-group SHA, and keep the issuer policy and evidence writes beyond candidate control. Prove the candidate cannot mint the App's status or alter its workflow, policy, or ledger. If a protected GitHub-hosted issuer cannot be demonstrated, continue advisory reporting and owner review with enforcement disabled. An external issuer or plan change requires a separate decision.

## Offline rehearsal

Run `node --test scripts/trusted-evidence-proof.test.mjs`. The proof models one trusted observation per repository, run and attempt, with independent immutable source, policy and test object IDs and a manifest digest. It verifies a serialized log against an independently supplied terminal digest, accepts identical acknowledgement retries, retains a distinct rerun attempt and rejects tampering, replacement, replay, truncation and missing checkpoints. The harness uses synthetic data and no credentials.

This proof covers local integrity and idempotence. It assumes the manifest, observations and checkpoint originate from independent trusted sources. It does not validate manifest contents, make storage writes, publish status, establish credential isolation or authorize promotion. Restore from a real protected ref after diagnostic expiry, reject untrusted candidates in a release-hooks-disabled merge queue and measure costs and recoverability before counting any result.

### December 18 recovery exercise

For staging revision `57294e66`, all five archive sizes and SHA-256 digests matched GitHub metadata. Each contained one receipt. Playwright discovery on the same Git tree reproduced each project's 63 case IDs. All 315 cases reported first-pass success. A standalone Git ledger restored the sanitized manifests without artifact access. A stale create against the existing local ref failed and left the checkpoint unchanged. The protected reader classified this exercise as feasibility only, with zero qualifying revisions and enforcement off.

The candidate still runs the browser tests and produces the receipts. The local inventory and checkpoint share that source of trust. At inspection, default branch `e7c866ca` lacked the qualification workflow and exception policy. The protected rollout and monitor were disabled. Before counting a revision, demonstrate independent collection and writer restrictions, verify rejected unauthorized writes and interruption recovery on a governed ref, and repeat restoration after confirmed artifact expiry (expected December 25 for the seven-day receipts). The local exercise cannot establish hosted durability.

## Shared TEST claim rehearsal

Run `node --test scripts/protected-release-claim.test.mjs` for the offline
[#582](https://github.com/groupi-app/groupi/issues/582) checks. No workflow
uses this module. It cannot activate releases or earn qualification credit.

The reviewed controller must independently establish the current protected
main revision and workflow, eligible merged PR, protected test push, candidate
commit and tree, component configuration revisions, TEST project and targets,
run and attempt, and explicit owner approval. Supply this expected binding as
`approval` from trusted state. Never copy it from a candidate report. Verify the
complete qualification report separately, including all adverse attempts,
inventory, isolation and cleanup, and supply its SHA-256 as
`verifiedQualificationDigest`. Missing provider proof must stop the controller
before it calls the rehearsal.

`verifyReleaseEvidence({ approval, records, checkpoint, verifiedQualificationDigest, now })`
checks the independently pinned ledger tip against the exact compact UTF-8
`JSON.stringify(approval)` bytes, including key order. The observation source
is the candidate commit. The manifest also binds its tree. Use epoch
milliseconds for approval, expiry and clock values. The observation must
fall between approval and the current time. The rehearsal caps approval age
at 15 minutes and honors earlier expiry. This provisional limit needs owner
review before activation.

`rehearseReleaseClaim(directory, readEvidence, clock, action)` takes the
existing `staging.lock` in a pre-existing, private POSIX directory before
reading evidence. It syncs exclusive revision, approval and run records and
rechecks freshness before calling the simulated writer with the binding.
Use a single lease for backend and alias changes. Do not nest the rollout
adapter's lock or claim the same revision twice. Only verified and recovered
outcomes unlock after a claim. On runner loss, partial persistence, unknown
status or lost acknowledgement, stop and have the owner reconcile both
providers and migration state. Preserve consumed claims during recovery.
Recheck the protected head and provider state before publication.

The local model assumes trusted inputs and storage. It cannot prove issuer
identity, atomicity across hosted runners, independent checkpoint retention
or an exclusive provider writer. Keep hosted release admission disabled
until those controls and recovery after artifact expiry have been demonstrated.

## Restore a Git checkpoint locally

From a trusted tooling checkout, run the reader with the evidence Git checkout as
its working directory. Use the full Git commit ID and terminal ledger digest
recorded by the trusted observer. Keep this pair outside candidate-controlled
workflow inputs and artifacts. Use a separate reviewed copy of the reader.

```sh
node /path/to/reviewed/groupi/scripts/read-trusted-evidence.mjs COMMIT CHECKPOINT
```

The reader expects `ledger.json` and one `manifests/<sha256>.json` per referenced
digest in that commit's root tree. It ignores working-tree changes and Git
replacement objects, disables lazy fetching, and fails if objects are missing,
invalid or too large. Each blob read is capped at 1 MiB in this prototype. It
emits records and verified JSON manifests only after the full checkpoint and
all manifest bytes verify. Run it locally on sanitized manifests. Its output
includes those manifests.

For [#512](https://github.com/groupi-app/groupi/issues/512), the independent
observer first builds and validates the combined report, including deployment
and browser outcomes. This reader can restore the archived report for display
or revalidation. Count and freshness decisions still belong to #512's policy
evaluation and must use verified observations. A digest match alone provides no
assurance about what a manifest claims.

If a writer loses acknowledgement, recover the commit from the governed ref
and obtain the trusted checkpoint through the independent observer. Verify the
commit and checkpoint before checking whether the original run attempt is
already present. Reuse the original observation on retry. If no trusted
checkpoint is available, fail closed for automatic recovery. The local
rehearsal covers successful restoration despite a damaged working copy,
checkpoint mismatch and changed committed manifest bytes. It does not prove
GitHub ref protection, hosted writer identity, compare-and-swap behavior or
availability after hosted retention expires.
