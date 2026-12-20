# Protected production promotion runbook

[#513](https://github.com/groupi-app/groupi/issues/513) remains in preparation.
The policy and rehearsal fixtures run offline. The [trusted queue observer and
dispatcher](prospective-merge-rehearsal.md), [hosted qualification
history](staging-qualification.md), and [solo PR rules](solo-maintainer-pr-protection.md)
must be verified on GitHub before this check can protect main. All settings
changes and hosted rehearsal require owner authorization.

## Connect the protected check

Use one PR per merge group. Load the protected check implementation and
policy from a trusted ref independent of PR source. Pin the workflow, check
source, repository, event and reviewed policy digest. Use the [trusted evidence
reader](trusted-github-verification-evidence.md) and a protected ledger to
resolve and validate artifact provenance and normalize staging reports. Keep
the ledger and protection configuration outside candidate write permissions.
Reject missing observations and fail the actual queue check for any blocked
decision. A fixture, generic CI result or candidate-controlled workflow cannot
supply an activation record or fulfill the protected check.

Resolve the queue target, live membership, PR head, base, prospective commit
and full tree independently. Bind staging context, findings and reports to those
observations. Re-read live settings and queue state immediately before
publishing any admission. Route verification requests through the protected
dispatcher and reevaluate after evidence arrives. Authenticate the owner using
a GitHub-authenticated actor and current owner authority. Resolve the approval
from an immutable or independently pinned record tied to the reviewed
revision, and verify the record still authorizes the exact live candidate.
A mutable comment, label or actor name asserted in an artifact is insufficient.
Use the same PR and CI standards for automated changes and ordinary PRs.

The policy requires automatic deployment, publishing and store hooks to be
disabled for the gate's target. Audit web and Convex deployment, automated
Changesets and CLI releases, mobile production workflows, provider
integrations and external webhooks. Schedule production deployments, package
publication and store submission through separately authorized paths.

## Rehearse and activate

1. Save the effective branch rules, bypass lists, workflow revisions, check
   provenance and hook configuration. Confirm the exact non-production target
   `merge-queue-rehearsal`, protected queue and disabled release hooks. Obtain
   authenticated owner authorization for rehearsal of the pinned policy digest.
2. Run the offline policy suite with
   `node --test scripts/{prospective-merge,protected-promotion,staging-qualification,solo-pr-policy}.test.mjs`.
   Run each case from `rehearsalCases` on the protected target and retain a
   distinct queue check link for its observed admission or rejection. Induce
   failures through the authorized rehearsal setup. Confirm forged PR checks
   cannot satisfy the rule and direct pushes or routine bypasses are rejected.
   Preserve the observed outcomes, settings and input provenance in a protected
   rehearsal checkpoint. Offline outcomes and synthetic reports cannot qualify.
3. Verify the ten distinct consecutive qualifying staging revisions according
   to #512 and confirm the latest qualifying revision is current. Pin the
   immutable qualification and rehearsal checkpoints. Obtain explicit owner
   activation for both checkpoints and the reviewed policy digest. Record the
   qualifying revision and run in the activation record returned by
   `pinActivation`. Keep that record after later failures. A clean qualifying
   fix can be admitted once candidate verification is fresh. A material policy
   change blocks admission pending reviewed requalification.
4. After owner authorization, pause pending merges and enable the exact
   protected queue check on main with bypass disabled. Read back effective rules,
   check source and release hook state. Demonstrate rejection for an
   ineligible candidate without merging to production. Keep the rejected check
   link and settings evidence with the activation record. Keep #513 open until
   hosted rehearsal, activation and rejection are evidenced.

## Infrastructure emergency

Keep protection active. Confirm the outage with the trusted observer. Record
the complete observed check state, including verified cleanup and isolation,
and identify each unavailable infrastructure check. Investigate any ambiguity
first. Product, security, authorization, isolation and cleanup failures
disqualify the emergency. Continue to require applicable ordinary CI and
revision-specific review and release authorization.

Obtain a fresh authenticated owner approval binding the target, policy digest,
head, base, exact prospective SHA, incident and unique occurrence,
check-state digest, unavailable check list, reason and follow-up issue.
The evaluator accepts approval for 15 minutes. Verify that the follow-up
issue exists and remains open. Read live state immediately before reservation
and again before returning admission. The protected store must atomically
reserve both the approval ID and incident occurrence across concurrent
requests. Persist the full reservation and audit its result. An uncertain
write, interrupted runner, stale decision or state change after reservation
consumes the reservation without permitting retry. Changed facts need new
owner approval and a newly verified occurrence. Each admitted check must
attach the durable exception and follow-up links. Keep the exception separate
from normal clean staging evidence and qualification.

After recovery, attach fresh verification for the SHA and resolve the
follow-up. Read back the rule and bypass settings and confirm normal admission
and rejection. If the protected check or ledger is unavailable, admission
stays blocked.

## Owner suspension and restoration

If a control itself must be changed, require separate owner authorization
and record the incident, exact change, reason, rollback settings and intended
restoration time. Pause the queue and automated releases for the entire
change window. Preserve PR protections, prevent direct pushes, and verify the
effective state. A suspension supplies no release eligibility. Restore the
saved settings and verify them directly on GitHub. Rehearse rejection and
admission on the protected target with release hooks disabled before
resuming reliance on the gate. Record both sets of rules, checks and recovery
evidence in the incident follow-up.
