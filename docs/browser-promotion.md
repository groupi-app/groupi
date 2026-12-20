# Browser verification and promotion

[Readiness](browser-verification-readiness.md) defines the local and hosted
evidence. [Staging rollout](staging-reliability-plan.md) tracks implementation
and recovery. The [protected promotion runbook](protected-promotion-runbook.md)
covers preparation, rehearsal and owner activation under #501.

1. Keep verification observational until ten consecutive distinct eligible
   staging revisions pass. Require standard CI, full desktop inventory with
   approved exceptions only, first-attempt passes, verified isolation,
   no outbound deliveries, cleanup receipts and verified hosted staging.
   Repeats, partial runs, reuse for docs, scheduled or manual runs and #514
   evidence do not increment the streak.
2. Confirmed infrastructure incidents and safely superseded work pause the
   streak only with confirmed cleanup. Product failures, flakes, unexpected
   skips, isolation or safety failures and missing cleanup reset it.
3. Rehearse admission and rejection with production hooks disabled. Include
   ordinary and version PRs, changed heads and bases, the tenth revision,
   expiry, exceptions, forged reports, failed cleanup, staging outage and
   emergency replay. Retain accepted and rejected results. Pin protected records,
   verify write restrictions and provenance, and obtain explicit owner activation.
4. Require PRs on `test` and `main` with applicable CI, self-review,
   AI-assisted review for implementation, and resolved findings on the latest
   revision. Allow zero separate human approvals under solo-maintainer rules.
   Disable direct pushes and routine bypass. Auto-merge to `test` requires
   authorization for the individual PR.
5. Evaluate the prospective `main` merge group with one PR per group initially.
   Request missing or stale evidence automatically. Bind verification to the
   actual tree, including bot and Changesets PRs, with equivalent hosted staging
   evidence. Re-evaluate on head/base changes, seven-day expiry, relevant drift,
   expired exceptions or adverse evidence. Narrower equivalence requires
   separately validated fingerprints of application, schema, build, environment,
   dependencies and policy. An older candidate may proceed after a newer
   unrelated regression when independently verified, unaffected and staging
   remains healthy.
6. Withhold admission on material failures or untrusted evidence. Preserve
   active enforcement during incidents. Review requalification after material
   verification changes. Obtain explicit release authorization before admitting
   to `main`. Separately authorize production deployment, package publication
   and store submission. Confirm automatic release hooks before activation.

## Infrastructure incident

Use a single-use emergency record only for an infrastructure outage. The
owner must explicitly approve the occurrence and exact prospective SHA, and
record the incident, unavailable checks, reason and mandatory follow-up.
Authenticate the approver, verify the candidate again, consume approval once
and attach fresh verification following recovery. Changed SHA or changed
results require new approval. Product, authorization, security, isolation and
cleanup failures always block. Restore protections and preserve the durable
approval and consumption records. Any owner-directed suspension and
restoration must be authorized, audited and verified through a protected
rehearsal before relying on admission again.
