# Shared TEST monitoring

The [six-hour workflow](../.github/workflows/staging-monitor.yml) runs
`node --test scripts/staging-monitor.test.mjs` against disposable fixtures.
The hosted job stays disabled. Scheduled evidence never earns qualification
credit. See the [rollout contract](staging-rollout.md#scheduled-monitoring).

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

The [release ledger](staging-github-ledger.md) alone does not implement this
monitor lease or supply the complete probe configuration. Verify shared
exclusion and health consumption before requesting activation.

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
