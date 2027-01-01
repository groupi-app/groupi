# Shared TEST GitHub release ledger

[Phase 4](shared-test-release-plan.md) remains offline. The
[ledger](../scripts/staging-github-ledger.mjs) has an inactive
[GitHub transport](../scripts/staging-github-transport.mjs) with no default
credentials, network binding or bootstrap operation. Run
`node --test scripts/staging-github-ledger.test.mjs scripts/staging-github-transport.test.mjs`
for in-memory checks.

## Controller contract

Create one `stagingGitHubLedger(options)` per automatic release. Supply it
as the sole `ledger` to [createStagingRolloutAdapter](../scripts/staging-rollout-adapter.mjs).
Keep advisory candidate requests separate. Never wrap this adapter in the
file ledger or POSIX rehearsal. Only trusted controller code may call it.

- Supply the adapter's reviewed `projectId` and `currentTest()` plus an epoch
  millisecond `clock()`. Bind `verifyExclusiveWriters()` to that project,
  TEST alias, backend and protected ledger. Require literal true. Continue
  checking writer authority at each provider operation in the adapter.
- `readEvidence(revision)` must independently authorize the exact protected
  release and supply the [verified evidence inputs](trusted-github-verification-evidence.md#shared-test-claim-rehearsal).
  Keep full evidence and checkpoints in independent trusted storage.
- `withExclusiveRollout(action)` scopes the coordinator. Its pre-claim work
  must be read-only. Await `claim(revision)` once and proceed only on true.
  The claim atomically consumes revision, approval and run across attempts
  and holds the sole writer slot. Admission rechecks freshness, writer
  control and the protected revision after persistence.
- `publish(revision, pair)` stages verified identities. Only a successful
  return from the outer scope confirms publication. A verified outcome
  requires this pair and a fresh head check. A recovered outcome requires
  the independently checked pair in `outcome.recovery`. Each terminal
  commit records both component identities and clears the hold together.

## Protected transport and recovery

The proposed branch is `groupi-app/groupi` at `shared-test-ledger`.
Provisioning requires separate approval. The initial `releases.json` must
contain exactly `[]`. Preserve compact JSON bytes, key order and all entries.

Use a dedicated branch containing only this regular file. Supply the protected
controller's `stagingGitHubTransport({ fetcher, token, verifyHead })` to both
release and monitor ledgers. The fetcher must honor redirect rejection and
timeouts without retries. The transport targets GitHub GraphQL, binds the
ref ID and expected commit, and refuses files over 512 KiB. Monitor growth
before reaching that limit. Never truncate history to regain capacity.

For each read and immediately before writing, `verifyHead` receives
`{ repositoryNameWithOwner, repositoryId, branchName, path, refId, oid, contents }`.
Return literal true only after independently checking branch protection,
publisher identity and history continuity against a trusted checkpoint.
The transport cannot supply this authority. Hosted schema compatibility,
permissions and checkpoint persistence still require a disposable rehearsal.

- `transport.readHead({repositoryNameWithOwner, branchName, path})` returns
  `{oid, contents}` with complete UTF-8 text at that exact commit. Reject
  missing, truncated, stale, untrusted or rewritten history. Verify branch
  protection, publisher identity and continuity against an independent
  checkpoint. Never initialize on read failure.
- `transport.createCommitOnBranch(input)` accepts GitHub's mutation input,
  including `expectedHeadOid` and one base64 file addition. Return the
  unwrapped `{commit: {oid}}` payload only on unambiguous success. Reject
  GraphQL errors and never retry with a substituted head. The ledger checks
  the returned commit and full contents against a fresh read.

On conflict or lost acknowledgement stop and reload independently. A lost
final response can mean a completed terminal commit. Check protected
history before acting. Runner loss, unknown provider effects and nonterminal
outcomes leave an admitted claim held indefinitely. Never delete replay keys.

Drain and fence previous writers before owner recovery. On a separate
controller call `reconcile(expectedHead)` for the reviewed held tip.
`verifyOwnerReconciliation({head, claim, projectId})` must independently
authenticate the owner decision for this exact tip and claim, confirm
writer shutdown, both provider identities, compatibility and migration
state, and return the checked pair or throw. The ledger rechecks writer
control and records reconciliation against that head. It cannot fence a
running provider job or authorize data restoration.

Before hosted use prove branch isolation, update restrictions, deletion
and force-push prevention, cross-provider writer exclusion, interruption
handling, storage growth limits, retention and cost. Exclude ledger commits
from builds and releases. Keep hosted admission disabled pending review
under [ADR 0016](adr/0016-coordinated-shared-test-releases.md).
