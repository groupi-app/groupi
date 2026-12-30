# Shared TEST monitoring

The [six-hour workflow](../.github/workflows/staging-monitor.yml) runs
`node --test scripts/staging-monitor.test.mjs` against disposable fixtures.
The hosted job stays disabled. Scheduled evidence never earns qualification
credit. See the [rollout contract](staging-rollout.md#scheduled-monitoring).

- [Protected caller](#protected-caller)
- [Shared lease and recovery](#shared-lease-and-recovery)
- [Incident writer](#incident-writer)

## Protected caller

Supply [scheduledMonitor](../scripts/staging-monitor-adapter.mjs) with a
trusted numeric Actions run ID as `evidence`, a read-only `fetcher`, reviewed
pair compatibility when needed, and separate lease and GitHub transports.
Only a confirmed 502, 503 or 504 permits a second full probe. A mismatch
on the public alias fails immediately outside rollout.

`acquire()` must atomically exclude rollout, recovery and other monitors.
Return null, `busy` or `uncertain` status to defer without changing health.
An acquired lease supplies `status: 'acquired'`, a unique string generation,
the complete last verified pair with approved smoke settings, and these methods.

- `currentGeneration()` checks ownership and returns the current generation.
  A changed generation defers the check. Throw if ownership is uncertain.
- `publish(report, generation)` atomically checks ownership and generation,
  persists the report and returns true after confirmation. Consumers must
  treat an outstanding attempt as unverified and hold routine releases.
- `release()` releases only this lease. A failed write or runner loss must
  leave the durable lease held until owner reconciliation.

## Shared lease and recovery

Run `node --test scripts/staging-monitor-ledger.test.mjs` for the offline
rehearsal. Pass `acquire` from
[stagingMonitorLedger](../scripts/staging-monitor-ledger.mjs) to the protected
caller. Use the [release ledger](staging-github-ledger.md) transport, project
ID and `verifyExclusiveWriters` check. Both controllers compare and update
the same protected branch head. Empty history, a held release or an active
monitor defers the check without changing health.

Acquisition records `pending` on the latest terminal release. Its generation
is the branch head before acquisition. Supply a trusted
`readPair({generation, projectId, revision, checkpoint, status})` that retrieves
the complete accepted pair and approved smoke policy from independent
protected storage. For recovery, retrieve the pair actually restored. The
adapter compares both commits, fingerprints and deployment IDs with the
ledger and checks the project and smoke settings. A failed lookup retains
the hold. Keep probe configuration out of the ledger.

Publication records the sanitized report as `published`. The lease stays
held through issue reconciliation. Only release of that lease changes the
status to `complete`. A complete unhealthy report permits only an independently
approved corrective release. Another monitor can verify recovery. Each
write compares the latest confirmed head and preserves the generation.

After interruption or a lost response, inspect the protected history and
issue state before retrying. A completed write may already be visible.
For a remaining pending or published lease, fence the previous runner
and reconcile all issue writes. Call `reconcile(expectedHead)` with the
reviewed tip. Require `verifyOwnerReconciliation({head, projectId, generation,
release})` to authenticate that exact owner decision, verify shutdown and
confirm issue reconciliation before returning literal true. This records
`uncertain`, invalidates the old lease and allows a fresh probe. All releases
remain blocked until that probe completes. Never clear a hold by timeout.
Hosted integration and branch protection still require separate rehearsal
and approval.

## Incident writer

Keep issue permissions in a separate protected writer. Bind `botId` to its
numeric GitHub account ID. Provide `github.list(repository)` with complete,
fresh, paginated GitHub issue records including closed issues. Throw on
partial reads. Implement `github.create(repository, fields)` and
`github.update(repository, number, fields)` without automatic write retries.
Exempt monitor incidents from stale closure and reserve their bodies for
the writer. Put operator notes in comments.

The writer matches the repository, bot and exact reason marker. It records
each failed run link once and closes incidents with a recovery link only
after a complete pass. It reads back the exact body and state even after
a lost response. If verification fails, reconcile the issue number, marker,
run link and state under the retained lease before allowing another attempt.
Verify any outstanding health publication too. Hosted rehearsal, issue
writes and activation still require separate owner authorization.
