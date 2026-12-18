# Agent Workflow

Use this guide to select a checkout, verify a change and report outstanding acceptance checks.

- [Checkout and diagnosis](#checkout-and-diagnosis)
- [Runtime readiness](#runtime-readiness)
- [Local verification](#local-verification)
- [Handoffs and PR watches](#handoffs-and-pr-watches)
- [Changeset approval](#changeset-approval)
- [Worktree review](#worktree-review)

## Checkout and diagnosis

For T3 Code, review the [project actions and checkout instructions](t3.md) before importing actions.

Follow [worktree kickoff](worktrees.md) on creation and reopen. Match the canonical checkout, common Git directory, branch and reviewed revision to the task. Run kickoff from independent trusted tooling. Keep reviews install-free. Skipped setup stays pending. For authorized initialization or targeted repair, use the launcher's trust checks and repair preview in that guide.

From a trusted root with Node 22 or 24 and pinned pnpm, run `pnpm run doctor --explain` offline. Keep `run` to select the repository script instead of pnpm’s built-in doctor. For machine-readable output use `node scripts/workflow/doctor.mjs --json` directly to avoid the package manager banner. Combine `--web`, `--mobile`, `--backend`, `--shared` and `--pr` or use `--all`. Doctor reports prerequisites without installing anything. Check [script policy](../../.agents/rules/scripts.md) and use `node scripts/workflow/policy.mjs --json` to check policy alignment. Preserve native enforcement. Client hook interception needs separate verification.

For structured reports append `--json`. Read individual checks and open gates even on mixed outcomes. Exit 3 indicates an internal error, 1 a failed check, 2 a blocked prerequisite and 0 no blocking result for the selected scope.

## Runtime readiness

At kickoff list the browser and device checks the feature needs. Use `node scripts/workflow/runtime.mjs status --port 3000 --json` with the intended port to inspect local ownership. Leave borrowed processes running. Local runtime starts, previews, builds and Convex dev/deploy remain blocked. See the [command policy](../../.agents/rules/command-policy.json). Keep [authenticated browser isolation](../adr/0014-isolated-authenticated-browser-verification.md) in scope. [Local verification](../adr/0015-local-browser-verification.md) remains proposed.

For an authorized public preview, set PREVIEW and BACKEND to the expected HTTPS origins and run from the candidate checkout.

```sh
node scripts/workflow/doctor.mjs --web --online --url="$PREVIEW" --sha="$(git rev-parse HEAD)" --backend="$BACKEND" --json
```

Follow [verification readiness](../verification-readiness.md) for deployment discovery. Record each prerequisite as ready, missing or unverified and recheck after source or deployment changes.

- Frontend URL and deployed SHA containing the feature.
- Matching backend API and schema revision. Health proves reachability only.
- Isolated signed-in test identity and authorized mutations. Signed-out smoke tests leave authenticated navigation open.
- For native checks, matching installed build, backend and available device or simulator. Verify VoiceOver by observing focus and announcements.

Continue independent checks when blocked. Request only missing setup or authorization. Record exact outstanding checks in [integration status](integration/current-status.md) and verify dated evidence before relying on it.

## Local verification

Use the intended target consistently. Local comparisons can use stale refs. Confirm the actual PR base and head before reporting readiness.

```sh
node scripts/workflow/impact.mjs --target test --json
pnpm verify:quick --target test
pnpm verify --target test
node scripts/workflow/verify.mjs results --target test --json
```

1. Inspect changed paths, downstream consumers, risk and reasons for excluded checks. Resolve uncertain comparisons.
2. Use quick checks during edits for eligible file formatting, lint, affected types and tests. For tests alone use `pnpm verify --suite affected` or select `web`, `mobile`, `shared`, `convex` or `all`.
3. Standard verification includes `pnpm check`, workspace source validation and selected tests. Check which commands ran. Changed Convex inputs or declarations can block execution. Follow script policy for separately authorized generation and backend validation. A manual generation claim cannot clear the freshness gate.
4. Inspect the latest task report for stage, reuse and stale evidence. Pass the same `--task` ID throughout if overriding the checkout default. Rerun when inputs change. Keep failures reproduced on the base visible.

Report local evidence separately from live CI, deployment and acceptance. Check current branch requirements and the full matrix. The [CI baseline](../ci-baseline.md) describes offline comparison and scheduling rollback. Post-change performance needs comparable live runs.

Use `pnpm verify:pr --kickoff --issue 533 --target test` to identify acceptance scenarios. Substitute the actual issue and target. Run `pnpm verify:pr --target test` for standard offline checks or add `--inspect` to read existing evidence without rerunning them. Live GitHub checks require separate authorization and `--online --pr N`.

The Codex shell guard denies online verification and handoff updates even after approval. Hand the reviewed command and sanitized input to the authorized human operator for supervised execution. Do not bypass the guard.

Live acceptance requires a trusted supervisor calling `runVerification(argv, observe, observeGeneration)` from `scripts/workflow/verify.mjs`. Its synchronous observer must verify the current challenge and return it with independently observed facts. Critical work requires explicit `executionApproved` evidence. A separate synchronous generation observer can return the complete challenge plus `generated: true` only after independently confirming authorized generation for the exact source and declarations. The standalone CLI has no trusted observer and leaves these gates open.

## Handoffs and PR watches

Resume with `pnpm handoff:show --task issue-533`. To save a milestone, pass a reviewed JSON record on stdin to `pnpm handoff:update --task issue-533`. Follow the [handoff example](../../scripts/workflow/handoff.test.mjs) and include the latest `milestone.id` as `previousId` after the first update. Keep credentials and raw logs out of records. Recheck approvals before acting.

Use `pnpm watch:plan --pr 123` to preview coverage and `pnpm watch:status --pr 123` for the last saved observation. Replace 123 with the actual PR number. Both commands run offline. Check the native Watch control on the parent T3 thread for live coverage.

See the [managed remediation simulation](automation.md) before using `pnpm watch:pause` or `pnpm watch:resume`. Both require review and change private simulation state only. Native T3 controls remain unchanged.

For a saved watch with a head revision and events, preview a digest locally. Delivery is simulated.

```sh
node scripts/workflow/watch.mjs status --pr 123 --json | node scripts/workflow/notifications.mjs --json
```

For multiple PRs, pass the following JSON on stdin to `pnpm digest:preview`. Populate `reports` with complete watch reports from `--json` and set `at` to the desired UTC time. Set `mobile` to true to simulate mobile delivery.

```json
{
  "reports": [],
  "at": "2026-12-17T15:00:00.000Z",
  "focus": false,
  "allowCriticalOvernight": false,
  "mobile": false
}
```

## Changeset approval

Run `node scripts/workflow/changeset-check.mjs --target test --json` against the intended target. Review exemptions, mixed work and package coverage. Follow [batch review](../changesets.md#branch-aware-advice-and-batch-review) to present all pending summaries, packages and bumps together. Obtain explicit user confirmation before creating one note per feature or fix. Reuse existing approval within scope and reconfirm only changed choices. Implementation approval and local receipts alone grant no authority. Recheck coverage after creation.

## Worktree review

Run `node scripts/workflow/inventory.mjs --json` for local registrations and associations. A scan can refresh the private index under `$XDG_STATE_HOME/groupi` (default `~/.local/state/groupi`). Use `--cached` for display only. Pins are separate. Unknown activity or ownership needs investigation.

Preview one current inventory ID with `node scripts/workflow/plan.mjs --id "$ID" --json`. Add `--size` for an estimate. Both inventory and plan accept `--online` for authorized GitHub reads. Inspect risks, ignored data, unpublished work and active sessions. A preview never authorizes deletion. Obtain separate approval for each exact target and operation, including pruning registrations. Refresh the plan and revalidate identity and status before acting. Stop on any change.

## Deferred activation gates

Decision for [#533](https://github.com/groupi-app/groupi/issues/533) after
[#564](https://github.com/groupi-app/groupi/pull/564) and the
[#527](https://github.com/groupi-app/groupi/issues/527) evidence review.
Keep full verification and human release review. Merging the evidence reader
does not activate a policy or grant access. Revisit each gate separately.

- **Staging qualification stays advisory.** The [test run](https://github.com/groupi-app/groupi/actions/runs/50389449884)
  passed all 315 isolated cases, including mobile emulation. The local replay
  counted zero of ten qualifying revisions. A verifier outside candidate
  control must confirm inventory, attempts, isolation, delivery capture,
  cleanup and the deployed pair. Require reviewed configuration, hosted
  smoke and recovery from protected history after artifact expiry. Follow the
  [evidence trust decision](../trusted-github-verification-evidence.md) and
  [qualification contract](../staging-qualification.md). Keep protected
  rollout, authenticated staging automation and production promotion off.
- **Changesets stay in shadow mode.** Historical replay of promotion #439
  blocked on 15 unclassified paths, including the Python SDK and lockfile.
  The local hook lacked the bot identity that allowed the PR checker to
  validate consumed notes on #207 and #216. Review those differences,
  install the trusted checker on the target through normal review, and
  demonstrate [live parity](../changesets.md) before approving enforcement.
  A skipped legacy check cannot establish agreement.
- **CI keeps all nine groups.** The six comprehensive runs on #564 are
  insufficient for a [20-per-side comparison](../ci-baseline.md). Require
  reviewed shadow decisions, the [docs rehearsal](../ci-docs-rehearsal.md)
  and [paired experiments](../ci-benchmark.md) before their respective
  selection, caching or sharding changes. Preserve the strict summary.
- **Client automation remains supervised.** Verify provider hooks and watch
  freshness before relying on them. Keep notification delivery and
  remediation in [simulation](automation.md) pending separate approval.
  Worktree cleanup remains approval-based. Recheck each named checkout
  and operation before deletion or pruning. A merged PR grants no cleanup
  permission.
