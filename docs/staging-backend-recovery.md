# Staging backend recovery

The rollout workflow evaluates the recovery policy before it changes the staging
backend. Hold the rollout and preserve the last working frontend when evidence is
missing or inconclusive. Human QA may continue writing to staging after a recovery
point is taken.

| Change                         | Release prerequisites                                                                                                                                           |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routine function update        | Retain the prior deployable revision and its build inputs. Use this classification for function-only updates that preserve persisted data and client contracts. |
| Schema expansion               | Keep old records valid and old reads and writes working. Verify recovery point, retention, quota and client compatibility.                                      |
| Migration                      | Meet expansion prerequisites. Rehearse the data step with disposable records, including resumption after a partial run. Define a safe stopping point.           |
| Destructive or contract change | Meet migration prerequisites. Prove client migration and completion of any backfill before removing a field, endpoint, index or table.                          |

Use the riskiest applicable classification across the full rollout. A change with
unknown impact needs owner review before deployment. Preserve old fields and
functions while adding optional fields and compatible endpoints. Test reads and
writes with records created before expansion, the last working web build and
supported older mobile builds. Deploy the compatible backend and then the clients.
Backfill separately, verify completion, and retire legacy behavior in a later
release after confirming clients no longer depend on it.

## Evidence for the gate

`scripts/staging-backend-recovery.mjs` takes verified facts from the trusted
rollout. Source review and deployment identity checks happen before supplying
those facts. Candidate code or a manually supplied Boolean alone cannot establish
evidence.

- Pin the staging deployment identity, deployed backend revision and candidate
  revision. Check that the prior revision can still be deployed with its original
  build inputs and compatible configuration.
- For risky changes verify that the recovery point belongs to the staging
  deployment and prior revision, is usable and recent enough to meet the
  approved recovery objective, and will remain available through the approved
  recovery deadline. Check provider limits on backup retention and count as well
  as available storage headroom. Supply conservative required bytes based on
  the recovery operation, and require extra capacity beyond that estimate.
- Bind compatibility proof to the candidate revision. Record the prior web and
  older mobile revisions and the results for reads and writes against both old
  and migrated records. For contraction, also record the evidence that the
  affected clients have migrated. A scheduled deprecation date alone is
  insufficient.
- Evaluate freshness again before mutation. Keep source revisions, sanitized
  outcomes and review links in the readiness report. Keep recovery credentials,
  backup contents and provider download URLs out of the report.

## Failure and reverification

1. Stop the rollout. Retain the last working web deployment and its revision.
   Record the actual backend state, last completed step and whether data could
   have changed. If a migration is underway, reach its safe stopping point
   before relinquishing the deployment lock.
2. Escalate migration failures, uncertain writes and incomplete evidence to the
   owner. For a positively identified function failure in a routine or expansion
   release, redeploy prior code only when the prior revision has been proven
   compatible with **current** persisted data and both earlier clients. Proof
   from before the failed attempt is insufficient if data may have changed.
3. The recovery policy has no data restore action. If a recovery point is needed,
   rehearse recovery with disposable data and identify staging writes since the
   recovery point. Any persistent restore requires separate owner authorization
   and a reviewed plan to preserve or reconcile those writes.
4. Verify the recovered backend revision and its environment. Verify the retained
   or recovered web revision, backend binding, immutable frontend URL and staging
   alias, approved configuration and read-only smoke checks. Publish the outcome
   only after a fresh revision and deployment identity check.

## Rehearsal status

Run `node --test scripts/staging-backend-recovery.test.mjs` for a disposable
policy rehearsal. It exercises backup unavailability, quota, compatibility and
contraction gates, and recovery decisions with synthetic records including a
post-recovery-point QA edit. The owner still needs provider recovery-point
and quota evidence, an authorized disposable provider rehearsal, and a rerun
against the actual prior web, older mobile and candidate revisions before applying
this policy to a hosted risky release.
