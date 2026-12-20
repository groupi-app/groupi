# TEST rollout review for #442

[PR #442](https://github.com/groupi-app/groupi/pull/442) adds private bug reports, two tables and a cleanup cron. Hold the merge until the TEST backend and preview work together. The [workflow template](staging-442-review.yml.example) lives outside GitHub Actions discovery. Its protected job is disabled and exits with failure if the condition alone is removed.

## Reproduce the read-only review

Use a reviewed copy of these files based on TEST `475f75159defe6b99131b09fb6bca83da2a14ae5`. Run the following with Node 24 and GitHub CLI read access.

```sh
node --test scripts/staging-442-review.test.mjs scripts/staging-backend-recovery.test.mjs
node scripts/staging-442-review.mjs
```

The [inspection script](../scripts/staging-442-review.mjs) expects candidate `91bf5568408d9d00244fb8c0e30749540522f977` and the existing TEST backend `6e402f15b1b9769e92d075a7b0e7f20d95510ceb`. It checks both Git tree identities, the PR and five workflow results. A changed revision or workflow inventory requires a new review. Success is a point-in-time observation. It grants no release authority and does not verify individual jobs, secrets, provider access or restore capability.

## Independent review before activation

1. Review the workflow, pinned actions, scripts and their imports on independently protected orchestration source. The proposed manual entry point requires protected main in the Groupi repository. Include the template alongside any future installed copy for the offline tests. Never run candidate code with the controller's credentials. Require independent approval on the staging-rollout environment and restrict its permitted source. Verify exact checks, workflow provenance, current PR and protected TEST ref again under the lease.
2. Supply the [trusted provider and durable lease](staging-rollout.md). Serialize every writer, including Vercel alias updates. The current automatic path requires a real merged push. Explicit candidates are record-only. A separate reviewed provider operation is required for pre-merge TEST deployment. Do not construct a push event or enable the existing automatic job to simulate one.
3. Call `recoveryBlockers` with independently collected [recovery facts](staging-backend-recovery.md) immediately before mutation. Require no blockers. Supply an owner-approved maximum backup age in milliseconds, trusted current time, recovery deadline, backup retention and count evidence, storage headroom, prior deployable code and old-client read/write results. The manual backup for preview/test on 2026-12-20 included file storage and showed seven days of retention. Recheck freshness and restorability. Refresh expired evidence. Never assume the existence of a backup proves recovery.
4. Pin the prior alias and backend. Use a clean checkout of the candidate, canonical code generation and a reviewed deployment mechanism scoped to `zany-rooster-824`. Verify source identity after deployment. Stop on unexpected schema changes, unresolved writes or identity drift. Retain the lease on uncertain outcomes. Never restore data automatically.
5. Verify an alias-suppressed matching preview without changing the public route. Check managed IP header handling, direct-origin rejection, matching proxy configuration and the private Sentry destination. The offline browser suite rejects screenshots. Confirm real Sharp processing through one synthetic submission with a nonpersonal image, no account data, no email and no Replay. Confirm the receipt and intended Sentry event. Resolve unknown delivery before any further send.
6. Recheck both revisions and all gates before merging. Preserve branches. Verify the deployed pair and hosted checks after merge. Do not publish raw receipts, report IDs, credentials, backup contents or download links.
