# Browser verification before promotion

[Staging reliability plan](staging-reliability-plan.md) · [#501](https://github.com/groupi-app/groupi/issues/501) · [#513](https://github.com/groupi-app/groupi/issues/513)

## Observation and activation

Keep the existing PR and Changesets checks during observation. The promotion
workflow evaluates the GitHub merge queue result for `main`. A check with an
unset activation variable reports observation mode and fails. Leave the
workflow optional until qualification and rehearsal are complete.

Use the protected #512 observation worker and its durable SQLite ledger.
Configure the separate `groupi-browser-promotion` runner group for the
protected reusable worker at `refs/heads/main`, with read-only access to the trusted observation ledger and
its SQLite WAL files. Set the runner-local `GROUPI_VERIFICATION_CONFIG` to an
absolute path identifying that state directory. Keep the ledger outside the
candidate's write boundary. Verify that the candidate's install, test and
deployment processes cannot update the ledger, runner binaries, workflow
checkout or provider credentials. Keep promotion runners free of deployment
credentials. Verify the hosted runner restrictions before trusting results.

Use the latest clean staging request ID shown in the ledger as
`GROUPI_PROMOTION_ACTIVATION` after confirming its prefix of the observation
record contains ten consecutive qualifying staging revisions. Inspect the
sanitized reports and cleanup receipts together. Infrastructure and cleanly
canceled observations pause qualification. Flaky runs, unexpected skips, product
or isolation failures, and unconfirmed cleanup reset it. Repeated observations
of one revision contribute at most one to the streak. Candidate dispatches
never count toward the ten. An activation value pins the qualification
checkpoint so a later staging regression cannot silently disable enforcement.

Configure a ruleset for `main` requiring the merge queue and the protected
Browser Promotion workflow. Select the trusted workflow source in the ruleset.
Disable ordinary bypasses and direct pushes. If the GitHub plan or runner
policy cannot restrict workflow provenance and report access as described,
leave enforcement readiness open. Keep production deployment configured for
`main` and verify that the manual production paths only accept authorized
revisions from protected `main`. Production deployment, publishing and mobile
store submission retain their own approvals.

## Verify a candidate

1. Queue the PR for `main` and inspect the GitHub merge group SHA. Review the
   resulting code before publishing a candidate, including install scripts,
   browser tests and workflow changes. Apply the same review and queue path to
   version PRs and bot-generated updates. Repository automation may create the
   Changesets PR with a token that suppresses ordinary PR events. Queue the PR
   through the normal authorized user or GitHub App path and verify the
   `merge_group` event rather than relying on its PR creation event.
2. If evidence is missing, place the reviewed prospective merge revision on
   `verification-candidate`. Restrict branch writes to authorized maintainers,
   prevent routine Vercel previews and other deploy hooks for that branch, and
   dispatch **Authenticated Browser Observation** from protected `main` with
   the full SHA. Keep the candidate tip in place until admission. An authorized
   exact staging source can also provide evidence. The check fetches and
   validates the original merge-group ref and evaluates the tree without
   running candidate code.
3. Re-queue after the clean observation if the check failed or the candidate
   left the queue. A changed head or base creates a new merge result and check.
   Evidence carries across SHAs only for the same full Git tree, including
   package versions, lockfiles, configuration and tests. Seven-day-old cleanup
   receipts and expired browser exceptions require fresh verification.
   A newer unresolved result for the same tree blocks reuse of prior evidence.
   An unresolved staging infrastructure incident also blocks promotion.
4. Verify the required check actually blocks and then admits simulated
   candidates in a protected rehearsal branch or test repository with
   production, publication and store hooks disabled. Use the equivalent
   workflow target branch in rehearsal. Cover an ordinary PR, a Changesets PR,
   a changed base, changed head, missing and stale evidence, a flaky run, and
   a failed or missing cleanup receipt. Confirm a check from candidate workflow
   changes cannot satisfy the trusted rule. After switching on the real
   ruleset, confirm its active configuration and demonstrate rejection
   without merging to production.

## Emergency infrastructure incident

A release owner must inspect the candidate and document that the known
blocker is infrastructure only. Product, isolation, cleanup or security
failures forbid this process. Obtain a new explicit approval from an authorized
release approver in the incident issue. The approval must identify the exact
prospective merge SHA, incident reason, unavailable checks and the linked
mandatory follow-up issue. A new SHA or occurrence needs fresh approval.

Before using the separately controlled incident bypass, verify the approval
author and content against the issue, check for known product and security
signals, and record the authorization in the single shared protected incident
ledger. Supply a JSON file with `status` set to `infrastructure` and fields
`approval` (the exact GitHub comment URL), `sha`, `reason`,
`unavailableChecks` (an array), and `followUp` (the issue URL).

```sh
node scripts/browser-verification/record-promotion-emergency.mjs \
  /absolute/path/to/incidents.sqlite FULL_CANDIDATE_SHA /absolute/path/to/approval.json
```

The recorder atomically rejects reuse of the same approval comment and rejects
an authorization for a different SHA. It creates an audit receipt. The
required check reads only observation evidence. If an authorized incident
bypass exists in hosted policy, recheck the exact merge SHA before using it,
record the merge and receipt in the incident, and restore ordinary protection.
If that path changes the resulting tree or SHA, stop and obtain authorization
for the actual resulting commit. Complete fresh verification as soon as the
infrastructure recovers and attach the results to the follow-up issue.

## Completion evidence

- **Staging ready** requires deployed integration of the product fixes,
  authenticated browser journeys, Expo validation, fixture ownership and
  retirement, isolated disposable provisioning, capture-only delivery, and
  trusted reporting. Confirm the staging source and test destinations,
  three-browser evidence, and recovery/cleanup receipts. Record the historical
  orphan disposition and any unresolved records in #509.
- **Release enforcement ready** requires ten qualifying staging observations,
  the protected runner and active GitHub rule, and the hosted rehearsal
  evidence above. Preserve both failure and clean check URLs.
- Verify the acceptance evidence on every child issue from #502 through #513
  and both milestones before recommending #501 closure. Local simulations
  establish policy behavior. Hosted provenance, real candidate lifecycle,
  staging qualification, production ruleset configuration and enforcement
  require independent live evidence.
