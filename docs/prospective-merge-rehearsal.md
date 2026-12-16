# Prospective merge rehearsal

The evaluator in `scripts/prospective-merge.mjs` returns evidence status for
one queued PR. Use the prospective commit's full Git tree. Changesets and
other version changes follow the same rule as application changes. Any narrower
comparison needs a separately reviewed equivalence policy.

The protected caller must obtain the event candidate and independently resolve
the live queue membership, current PR head, current base, prospective commit
and its tree. Re-read all of them before each decision, including after a
verification run. A withdrawn or changed group requires a new observation.
The caller also supplies current staging health, unresolved findings, and a
digest of all material environment, dependency, build, test and policy inputs
outside the Git tree. A shared unresolved finding has a null tree. A
tree-specific finding must be scoped by the trusted observer.

Feed the evaluator the history from a separately pinned, protected evidence
checkpoint. Normalize only trusted staging reports validated through
`validateStagingReport`, including their full tree, run identity, observation
time and earliest exception expiry (null if the run used none). A candidate or
feasibility report alone cannot qualify the tree. Reports stay in the evidence
ledger after expiry so previous qualification decisions can be reconstructed.

When the evaluator returns `verification-required`, a protected dispatcher
can consume its `verificationRequest` through
`dispatchProspectiveVerification`. Pin the repository and workflow IDs,
workflow path, protected ref and immutable workflow revision independently of
the merge event. The dispatcher compares observed trust and identity against
that pin, re-reads the live queue ref and binds the deduplication key to the
workflow, ref, candidate and context. Its transport must atomically claim and
enqueue against current queue and workflow identities and return duplicate on
a repeated claim. The consumer must recheck both identities before executing
verification. Re-evaluate against live state when evidence arrives. Release authorization and activation
belong to the admission controller under #513.

## Rehearsal status

Run the offline policy and dispatch checks with
`node --test scripts/prospective-merge.test.mjs scripts/dispatch-prospective-verification.test.mjs`.
The transport runs against in-memory doubles in these checks. The workflow also exposes
that suite through manual dispatch on `merge-queue-rehearsal` in the
`prospective-merge-rehearsal` environment. The real queue-event job on that
target withholds admission pending the protected observer and dispatcher.

Before enabling hosted rehearsal, the owner must configure and verify the
protected branch, environment, queue, independent observer and checkpoint.
Confirm deployment, publishing and store hooks are disabled for that target.
Record both admitted and rejected queue events after connecting live queue
data and trusted staging records. The workflow currently records only a
blocked result on real events. Keep #529 open for the live observation,
automatic hosted dispatch, protected history and real admission rehearsal.
