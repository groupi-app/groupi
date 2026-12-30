# Coordinated staging rollout

The coordinator and provider adapter contract live in
[scripts/staging-rollout.mjs](../scripts/staging-rollout.mjs). The workflow runs
its disposable rehearsal on `test` and on demand. Its hosted job remains
disabled pending provider and GitHub trust verification. The legacy
deployment-status workflow supplies advisory public reachability.

## Table of contents

- [Owner controls](#owner-controls)
- [Provider adapter contract](#provider-adapter-contract)
- [Source and configuration reuse](#source-and-configuration-reuse)
- [Hosted acceptance](#hosted-acceptance)
- [Scheduled monitoring](#scheduled-monitoring)

## Owner controls

Supply a trusted `controls` store independent of the release request.
`read()` returns a versioned snapshot with `paused`, `reconciled`, `healthy`
and `automationEnabled`. Require an explicit unpaused, reconciled state.
Only owner-reviewed `corrective` requests may proceed during an incident.
`manual` dispatch always requires owner verification. Both require the
same authorized protected push, eligible merge, qualification and recovery
proof as an automatic request. Keep the original `automatic` kind when the
owner approves a protected push during qualification. Independent dispatch
earns no qualification credit.

`verifyOwner(request, snapshot)` authenticates the exact action and release
against protected evidence. It must be safe to recheck. Use
`adapter.setPaused(true, authorization)` to pause admission independently
of an active claim. Allow active writes to settle. Resume with
`setPaused(false, authorization)` only after reconciliation, healthy
monitoring and a fresh `verifyResume(snapshot)` check of the live pair.
The store's `setPaused(paused, snapshot)` must atomically compare the
generation, reject replay and record the decision. Resume cannot clear
a held claim or enable automation.

## Provider adapter contract

The protected caller uses
[scripts/staging-rollout-adapter.mjs](../scripts/staging-rollout-adapter.mjs) to
validate GitHub push metadata, read the exact protected branch, lock the shared
deployment, record immutable claims and guard alias moves. Rehearsals use
temporary repositories, ledgers and provider fixtures. Pass the real GitHub
event from the protected workflow and independently verify that the commit came
from an eligible PR merge with required CI. Deployment-status events provide
no authorization for this adapter.

Bind provider methods in a protected service process. The adapter passes
allowlisted target identifiers and Git source identities to those methods.
Provider implementations must keep management credentials out of candidate
build execution and redact provider diagnostics before reporting.

Use the [protected GitHub ledger contract](staging-github-ledger.md) for
offline claim rehearsals. Nonterminal outcomes after admission, including
supersession, retain its hold for owner reconciliation. Keep advisory
candidate requests separate. The file ledger requires a trusted persistent filesystem shared by every writer.
Its exclusive lease survives process exit and holds after uncertain outcomes.
Use durable storage outside the runner workspace or an equivalent durable
ledger backed by an existing trusted service. After a retained lock, verify
provider operations have stopped and reconcile actual backend and alias state
before releasing it under owner review.

- `withExclusiveRollout` owns the shared alias and backend mutation lease from
  preflight to publication or recovery. Use one GitHub concurrency group with
  active cancellation disabled and reconcile unfinished provider operations
  after runner loss. Queued work still rechecks the current protected `test`
  head on entry. Reconcile a missed current head in a trusted follow-up job.
- `claim` verifies the authorized merged revision against standard CI and
  atomically claims it in a durable ledger. Reject duplicates. Retry a failed
  claim only through a reviewed recovery procedure bound to that occurrence.
  `recordCandidate` persists an independently authorized and immutable explicit
  request. Keep these requests outside automatic rollout concurrency.
- `inspect` obtains the actual alias, web project, immutable preview and pinned
  backend identity from trusted provider metadata. Supply the reviewed Vercel
  project ID separately. It attests that every other writer is controlled.
  Verify prior retained web and backend identities and working compatibility
  before treating them as recovery targets. Preserve the details across retries.
- Prepare and validate the immutable web identity first. Before backend
  changes and routing, `verifyTransition` must independently verify the
  retained alias, actual backend, prepared preview, configuration and
  compatibility against the candidate. Recheck after gathering recovery
  evidence. Evaluate backup age against the controller clock at write time.
  `backendRelease` supplies the reviewed change kind, exact deployment and
  candidate revisions, prior web deployment ID, retained code availability and
  recovery evidence. See [Backend recovery](staging-backend-recovery.md).
  `deployBackend` stamps the clean candidate checkout and uses credentials scoped
  to the reviewed deployment. After destructive authorization returns, recheck
  the current head, release controls and exclusive writers before the final
  synchronous backup freshness check and dispatch. It waits until provider operations are complete or
  a migration has reached a safe stopping point. An uncertain outcome holds the
  rollout for owner review. Runner retirement cannot imply provider cancellation.
- `buildPreview` creates an immutable Vercel deployment with alias assignment
  suppressed and without backend deployment credentials. The coordinator
  verifies that preview before `routeAlias` compares the current alias target
  with the known prior target and assigns the new one. Reconcile any partial
  alias update before returning. Require conditional assignment against
  `expected` in both directions. After an uncertain assignment,
  `reconcileAlias` must prove provider operations have settled before
  containment. A single alias read cannot prove that. Require fresh
  `verifyRollbackTarget` compatibility before restoring the retained web
  deployment. Leave any third-party destination untouched.
- `backendFailure` classifies the actual provider outcome and supplies proof
  that prior code can serve the **current** records and clients.
  `restoreBackend` may redeploy prior code after the recovery policy allows it.
  It issues no data restores. `verifyRecoveredCompatibility` fails closed
  unless the verified hosted pair is still compatible, has approved public
  configuration and passes the read-only browser checks. After a risky backend
  write, verify the original snapshot again after recovery checks, including
  when the new backend stays live or prior code is restored. Recheck 168 hours
  of remaining coverage and any later deadline after terminal writer checks.
  Keep the claim held if availability or retention is uncertain.
- The protected adapter receives reviewed public smoke settings and Playwright
  browser types. Check the immutable preview against the verified backend
  before alias movement. Check both targets immediately after routing and
  again at least five minutes after acceptance, holding the claim throughout.
  A failed smoke follows alias containment. The advisory result includes
  `immutableEvidence`, `smokeEvidence`, `followUpEvidence`, `acceptedAt` and
  `followUpAt`. Only synthetic rehearsals inject `probes.now` and
  `probes.wait` in milliseconds. Retain full sanitized evidence separately
  from the protected ledger's component identities.
- `publishIfCurrent` conditionally publishes against the protected ref and
  provider deployment identities. Check current provider bindings and ref
  immediately before publication. Keep evidence immutable and candidate-keyed.
  Verify the ref on consumption too so evidence cannot become a mutable
  assertion about the latest revision during an external ref change.

## Source and configuration reuse

The checkout must expose immutable candidate and deployed Git objects. Metadata
contains the full Git tree stamped into each deployment. The caller also supplies
independently verified, public configuration revision IDs for each deployed
component and each intended target. Increment the corresponding revision after
reviewed changes to build images, environment policy, provider settings or other
inputs outside Git. Derive these IDs from public reviewed configuration records.
Keep secrets and secret-derived digests out of the evidence.

Web-only package changes can reuse the backend. Function-source changes can
reuse web when schema and generated client contracts are unchanged. Backend
release review is still required before changing live functions. Shared code,
schema, generated contracts, root build inputs and unknown tracked paths affect
both. Only reviewed Markdown documentation paths are ignored. Missing deployed
provenance prevents reuse. Missing intended configuration blocks the release.
Revisit these boundaries before adding cross-component imports or new build
inputs. The current web package consumes Convex generated references and types,
and both web and Convex consume shared source.

## Hosted acceptance

Verify the Vercel Git integration and the actual custom-domain routing rules
first. The existing `test` build skips Convex deployment, but a Git-linked
successful build can still change `test.groupi.gg` outside this coordinator.
An owner must prevent that alias assignment through the existing project
settings, or disable automatic builds for `test` once the protected replacement
is ready. Preserve other branches and production behavior. Prove no alternate
GitHub or Vercel hook or stale run can write the alias or backend.

Protect the workflow and orchestration source independently of the candidate.
Use environment restrictions and the narrowest available provider grants.
Candidate source must receive no provider management credentials. Verify the
exact Convex and Vercel targets, deployment leases, recovery point and quota.
Then rehearse successive merges, alias and backend failures, safe migration
stopping points and recovery in an authorized non-production context. Confirm
the hosted pair and desktop read-only browser observations through #525. All
results remain advisory pending #501 activation. No hosted rehearsals, workflow
activation or configuration changes were performed for the repository work.

Local rehearsal command

```sh
node --test scripts/staging-{rollout,rollout-adapter,readiness,backend-recovery}.test.mjs
```

## Scheduled monitoring

The staging monitor workflow runs its disposable rehearsal every six hours.
The hosted job is disabled while the protected rollout and monitoring adapters
are pending. The monitor reads the last trusted expected pair and configuration
from the rollout ledger. The HTTP probe checks the immutable and aliased web
identities, backend identity and health, public pages and the safe assertions
shared with the rollout browser smoke. Monitoring uses no login, browser
execution or provider mutations. It publishes no qualification credit.

Wire `monitorStaging` to a trusted caller that supplies `probeStaging`, the
workflow run ID and the following operations.

- `withIdleRollout` acquires a nonblocking lease shared with rollout, recovery
  and competing monitors, returning no snapshot if a deployment is active or
  its provider outcome remains uncertain. Hold the lease through publication
  and issue updates. A skipped check preserves existing health. Use separate
  GitHub concurrency groups so a monitor cannot displace a queued rollout.
- `publish` compares the trusted snapshot generation before recording sanitized
  reasons and the run ID in the staging health ledger. Consumers only use
  current-generation evidence from the protected writer. A failed publication
  leaves the latest monitoring attempt unverified.
- The separate issue writer looks up its open incidents by repository, trusted
  bot identity and exact reason marker. It creates one actionable issue per
  reason and closes it with a recovery run link after the complete probe passes.
  Issue mutations must reconcile ambiguous writes and reuse the same recovery
  marker on retries. Keep issue-write credentials out of the probe and any
  candidate checkout. Exempt open incidents from automatic stale closure.

A confirmed gateway outage at any HTTP probe stage can retry once. Ambiguous probe failures remain unhealthy without retry. The durable
ledger, provider lease and trusted issue writer still need owner-approved
integration and a non-production rehearsal with sanitized outage and recovery
links before hosted monitoring can be enabled.
