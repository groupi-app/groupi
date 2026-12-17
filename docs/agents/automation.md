# Managed remediation simulation

These commands replay decisions locally. They cannot subscribe to T3, send a
notification, run CI, edit files in a checkout, publish or merge. Keep T3
Supervised. Use Watch under Linked items on the parent thread for native
controls. See [watch and digest commands](workflow.md#handoffs-and-pr-watches).

## Pause and recover

Run with a private fixture state directory and synthetic identities. Send one
JSON object on stdin. Use short alphanumeric labels with underscores or
hyphens for actor, reason and other identifiers. Never pass credentials,
review text or logs. The simulator ignores extra fields.

```sh
printf '%s\n' '{"actor":"lead","reason":"incident"}' | node scripts/workflow/remediation.mjs pause --all --json
node scripts/workflow/watch.mjs status --pr 123 --json
```

Choose one of `--all`, `--pr 123` or `--workflow checks`. The global hold
wins, then PR, then workflow. Read `watch.managed` for holds, separate from
native coverage. Queued work stays with its caller. No automatic run is
scheduled. Reason `incident` returns affected simulations to manual review,
preserves history and leaves publications untouched.

For recovery, record a fresh authorized observation with
`node scripts/workflow/watch.mjs observe --pr 123 --json`. Both observation
and healthy native sync must postdate the hold. Run `remediation.mjs resume`
with the same selector. Supply the current pause entry’s `holdId`, actor, reason, workflow, numeric pr, owner,
taskId, head, base, revoked set to false, a future UTC expiresAt with
milliseconds and the exact authority label (`resume-all`, `resume-pr:123` or
`resume-workflow:checks`). Remove narrower holds separately. Record a fresh
observation for **each** PR after resumption before resubmitting pending
work. A global resume alone permits no action.

## Replay a decision

Run `node scripts/workflow/remediation.mjs simulate --json` with the same
identity and expiry fields as resume. Each call checks a healthy authorized
open non-fork watch. Only the supervising fixture supplies authority and proof.
These assertions cannot establish real permissions.

- Use action `status` for relevant activity and mode.
- Use action `activate` with each stage in order, `observe`, `notify`, `assist`,
  `bounded`, `evaluate`. Each transition needs separate authority such as
  `activate-observe` and a proof object with noDuplicates, noUnauthorized,
  pauseVerified and reconciled all true. Restart from observe after an incident.
- Only bounded mode accepts simulated attempts. Set action and authority
  independently to the same operation, one of `retry`, `repair`, `push`,
  `reply`, `resolve` or `merge`. Include access and inScope set to true.
  Retry also requires transient and merge requires requirementsMet and a
  non-draft PR. Use a stable task-wide operation id across queue redelivery,
  a normalized result identifier and normalized job, step and cause labels.
  Supply the verified cumulative CI-only retry count in ciRetries.

The locked private ledger at `watches/managed.json` counts attempts by task
and case-insensitive job, step and cause across revisions. Limits are two
retries including CI, three repairs and two corrective pushes. Repeated
results stop that failure for manual review. Treat blocked reports (exit 2),
missing history for an existing task or inconsistent counters as reasons to
investigate. Never regenerate a ledger to recover budget. Its checksum
detects accidental damage only. See the [CLI fixture](../../scripts/workflow/remediation.test.mjs)
for end-to-end examples.
