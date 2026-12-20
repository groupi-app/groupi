# TEST rollout review for #442

[PR #442](https://github.com/groupi-app/groupi/pull/442) adds private bug reports, two tables and a cleanup cron. Hold the merge until the TEST backend and preview work together. The [workflow template](staging-442-review.yml.example) lives outside GitHub Actions discovery. Its protected job is disabled and exits with failure if the condition alone is removed.

## Reproduce the read-only review

Use a reviewed copy of these files based on TEST `475f75159defe6b99131b09fb6bca83da2a14ae5`. Run the following with Node 24 and GitHub CLI read access.

```sh
node --test scripts/workflow/staging-442.test.mjs scripts/staging-backend-recovery.test.mjs
node scripts/staging-442-provider.mjs
```

The [provider CLI](../scripts/staging-442-provider.mjs) expects candidate `91bf5568408d9d00244fb8c0e30749540522f977` and the existing TEST backend `6e402f15b1b9769e92d075a7b0e7f20d95510ceb`. It checks both Git tree identities, the PR and five workflow results. A changed revision or workflow inventory requires a new review. Success is a point-in-time observation. It grants no release authority and checks the [reviewed job inventory](../scripts/staging-442-jobs.json) on attempt one, including 40 successes and 16 intentional skips. It also checks the protected branch, prior web alias and backend. The CLI has no deployment mode. Keep the review branch separate. Merging it into TEST changes the pinned base.

## Protected host contract

The controller implements the backend expansion step only. The environment, isolated release broker and shared durable storage are external prerequisites. None are installed by this draft. The workflow template cannot start a release. Never mount the socket on a general runner or accept evidence, deployment keys, arbitrary commands or endpoints from a PR.

A protected host imports `protectedExpansion()` with its defaults from a separately approved controller revision. The injectable dependencies are for offline tests only. All TEST writers must share the durable ledger at `/var/lib/groupi/staging`. Require exclusive host access, durable directory updates and a private, job-specific Unix socket at `/run/groupi/test-442.sock`. Authenticate the caller by protected workload identity and peer credentials. Reject missing protection, reused approvals and concurrent writers.

- Both HTTP POST requests carry repository ID 645521167, PR 442, the fixed target and priorWeb. The broker independently derives these values. Return HTTP 200 and bounded JSON on success. Never include secrets.
- `/v1/inspect` must independently verify the controller digest, workflow and job provenance, operator approval distinct from the initiator, immutable isolated artifact, canonical codegen, recovery and exclusive writer control. Return the checked bindings and evidence fields consumed by the controller, including an opaque 64-character lowercase hex reviewId, observedAt in epoch milliseconds and release.priorWebDeploymentId. Bind the ID to the job, artifact, release facts and approval. Enforce owner-defined backup freshness and recovery margin independently.
- `/v1/expand` also carries reviewId. Under the same exclusion, atomically revalidate all bindings including live CI, PR, base, prior alias, current backend, quota and backup age immediately before consuming the ID once. Reject drift and expired approvals. Only the isolated broker may apply the reviewed artifact to the pinned TEST backend. It must never run candidate scripts with credentials. Return the same reviewId, status expanded, deploymentId, commit, fingerprint and unchanged aliasDeploymentId. Journal outcomes outside Actions. Never retry an ambiguous operation.
- The controller checks the live pair again. A blocked result precedes a claim. An owner-review result retains the lock. Inspect the broker journal and actual deployments before any manual recovery. A backend-verified result leaves a permanent claim and authorizes neither a web alias change nor merge. Recheck both identities during subsequent acceptance.

## Independent review before activation

1. Review the workflow, pinned actions, scripts and their imports on independently protected orchestration source. The proposed manual entry point requires protected main in the Groupi repository. Include the template alongside any future installed copy for the offline tests. Never run candidate code with the controller's credentials. Require independent approval on the staging-rollout environment and restrict its permitted source. Verify exact checks, workflow provenance, current PR and protected TEST ref again under the lease.
2. Supply the [trusted provider and durable lease](staging-rollout.md). Serialize every writer, including Vercel alias updates. The current automatic path requires a real merged push. Explicit candidates are record-only. A separate reviewed provider operation is required for pre-merge TEST deployment. Do not construct a push event or enable the existing automatic job to simulate one.
3. Call `recoveryBlockers` with independently collected [recovery facts](staging-backend-recovery.md) immediately before mutation. Require no blockers. Supply an owner-approved maximum backup age in milliseconds, trusted current time, recovery deadline, backup retention and count evidence, storage headroom, prior deployable code and old-client read/write results. The manual backup for preview/test on 2026-12-20 included file storage and showed seven days of retention. Recheck freshness and restorability. Refresh expired evidence. Never assume the existence of a backup proves recovery.
4. Pin the prior alias and backend. Use a clean checkout of the candidate, canonical code generation and a reviewed deployment mechanism scoped to `zany-rooster-824`. Verify source identity after deployment. Stop on unexpected schema changes, unresolved writes or identity drift. Retain the lease on uncertain outcomes. Never restore data automatically.
5. Verify an alias-suppressed matching preview without changing the public route. Check managed IP header handling, direct-origin rejection, matching proxy configuration and the private Sentry destination. The offline browser suite rejects screenshots. Confirm real Sharp processing through one synthetic submission with a nonpersonal image, no account data, no email and no Replay. Confirm the receipt and intended Sentry event. Resolve unknown delivery before any further send.
6. Recheck both revisions and all gates before merging. Preserve branches. Verify the deployed pair and hosted checks after merge. Do not publish raw receipts, report IDs, credentials, backup contents or download links.
