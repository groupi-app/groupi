# Solo-maintainer PR protection

[#528](https://github.com/groupi-app/groupi/issues/528) prepares ordinary PR
protection for `test` and `main`. [#513](https://github.com/groupi-app/groupi/issues/513)
owns later production promotion enforcement and merge queue activation.

## Verified GitHub settings

Read-only inspection on December 16, 2026 confirmed the exact branch
targets, ruleset parameters and effective rules on both branches.

| Setting                                                                                   | `test`                                                              | `main`                                                              |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Active ruleset                                                                            | [Protect test](https://github.com/groupi-app/groupi/rules/13887664) | [Protect main](https://github.com/groupi-app/groupi/rules/13887660) |
| PR required                                                                               | Yes                                                                 | Yes                                                                 |
| Separate approvals                                                                        | 0                                                                   | 0                                                                   |
| Code owner, named reviewer, latest-push approver, extra approval for unattributed changes | None                                                                | None                                                                |
| Dismiss stale approvals on push                                                           | Yes                                                                 | Yes                                                                 |
| Resolve review conversations                                                              | Yes                                                                 | Yes                                                                 |
| Required GitHub Actions checks (app ID 15368)                                             | `Test Summary`                                                      | `Test Summary` and `Check for changeset`                            |
| Up to date with target branch                                                             | Required                                                            | Required                                                            |
| Force pushes and deletion                                                                 | Blocked                                                             | Blocked                                                             |
| Bypass list                                                                               | Empty                                                               | Empty                                                               |

Repository auto-merge was disabled. At head `9ce79409`, [PR #531](https://github.com/groupi-app/groupi/pull/531)
was open against `test`, GitHub reported `CLEAN`, and the required
[`Test Summary`](https://github.com/groupi-app/groupi/actions/runs/49929369794/job/153895189110)
passed. This records GitHub's eligibility readback for that revision. Before
and after settings snapshots were saved privately.

The rollout used the local policy simulation. A separate protected scratch
branch rehearsal and production promotion are pending. The hosted evidence
still needs an observed zero-approval merge and the negative rehearsal cases
described below.

## Ruleset change and verification procedure

1. Confirm the rollout window, inventory affected open PRs and automation
   identities, and pause merges during the change. Re-read both active rulesets,
   the effective branch rules, and repository auto-merge. Save the full settings
   privately for rollback. Run these read-only commands from any checkout.

   ```sh
   snapshot=$(mktemp -d)
   repo=groupi-app/groupi
   for branch in test main; do
     gh api "repos/$repo/rules/branches/$branch" > "$snapshot/$branch-effective.json"
   done
   for id in 13887664 13887660; do
     gh api "repos/$repo/rulesets/$id" > "$snapshot/$id.json"
   done
   gh api "repos/$repo" --jq '{allow_auto_merge}' > "$snapshot/repository.json"
   printf '%s\n' "$snapshot"
   ```

2. For future changes, rehearse on an explicitly authorized protected
   non-production target with deployment and release hooks disabled. Collect
   the rehearsal evidence below and confirm bots follow the PR path.
3. In **Settings → Rules → Rulesets**, edit the active rule for each exact branch.
   Keep the PR requirement and stale-approval dismissal. Set approvals to zero,
   clear required reviewers, and turn off code-owner approval, last-push approval
   and extra approval for unattributed changes. Require review conversation
   resolution. Clear the bypass list, including the organization-admin entry.
   Block force pushes and branch deletions. Preserve unrelated rules and
   branch targeting.
4. Add the existing `Test Summary` status check from GitHub Actions to both rulesets.
   Require the branch to be up to date. On `main`, also require the existing
   `Check for changeset` job if verified on the current PR trigger, with the
   repository's existing, explicitly approved label procedure. Verify each exact
   context and source against representative PR check runs before enabling it.
   Review current classic protections and effective org/repository rules for any
   pre-existing required checks and preserve them. Continue reviewing applicable
   CLI and deployment checks in the PR. Keep new observation checks optional.
5. Re-run the read-only commands into a fresh directory and compare effective
   results against the change list. Inspect each ruleset's bypass list directly.
   Verify a normally reviewed staging PR can merge without separate approval or
   an override. Record the rule links and sanitized evidence on #528. Leave
   promotion activation pending under #513.

GitHub enforces the active PR requirement, selected check contexts and review
thread resolution for actors without bypass. GitHub's check semantics can
accept skipped or neutral results. Confirm actual applicable job outcomes and
inspect workflow changes and check provenance as part of review. Configuration
permission still lets owners edit rules, so minimize such access and review
rule history after each change. [GitHub ruleset requirements](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)

## Revision-specific merge procedure

Record the PR, target branch, source head SHA and current target head SHA in
durable PR evidence. Read the diff, perform self-review and AI-assisted
implementation review, resolve findings from every source, and verify applicable
CI for the current revision. A GitHub conversation can be closed while a finding
recorded elsewhere remains open. Repeat the assessment after any head or base
change. Re-read both SHAs and check results immediately before the merge. For
`main`, obtain explicit owner release authorization for that revision and follow
the existing release path. The future protected queue is gated by #513.

Keep repository auto-merge disabled during rollout. GitHub's queued auto-merge
can remain enabled across a maintainer push or base change, so it cannot by
itself enforce authorization for the final revision. A permitted automatic
`test` merge needs explicit PR and revision authorization and a final review
and CI assessment. If an existing authorized tool executes the merge, have it
submit an expected head SHA and require up-to-date checks. GitHub's head
precondition protects the head; the strict status rule protects freshness of
checks against the base. Neither binds an owner's review to a new base SHA.
Use a manual merge when the final revision cannot be established. Repository
auto-merge also applies to `main`, so leave it off until enforcement or an
operator procedure can prevent premature release. [GitHub auto-merge behavior](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/automatically-merging-a-pull-request)

## Rehearsal and rollback

Run `node --test scripts/solo-pr-policy.test.mjs` for the local policy rehearsal.
It covers an eligible solo merge, changed head or base, unresolved findings,
failed CI and explicit release authorization. Operators can run
`node scripts/solo-pr-policy.mjs < evidence.json` to check an assembled evidence
object using the example below. Exit 0 indicates eligible input, exit 1 indicates
a policy blocker, and exit 2 indicates unreadable input. Replace example values
with verified evidence. The script evaluates supplied facts and makes no GitHub
requests. Authorization must come from an authenticated owner in the PR record.

```json
{
  "revision": {
    "pr": 42,
    "branch": "test",
    "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "base": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  },
  "review": {
    "pr": 42,
    "branch": "test",
    "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "base": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "selfReviewed": true,
    "aiReviewed": true
  },
  "findingsResolved": true,
  "ciPassed": true,
  "mode": "manual"
}
```

For `test` auto mode, include an `authorization` object with the four revision
fields and `kind: "test-auto"`. For `main` use manual mode and the corresponding
`"main-release"` authorization.

In the hosted rehearsal record one allowed merge with zero approvals, one
attempt with an unresolved review thread, one failed required check, and a
changed head or base. Record GitHub's merge block for the thread and failed
check. Demonstrate that revision-specific review and authorization are reopened
by procedure as GitHub may clear its merge block as soon as new CI passes.
Demonstrate a direct push rejection on the rehearsal branch using an ordinary
writer and confirm the admin account has no listed bypass. Keep PR and check
links and before/after settings. Hosted rehearsal and post-rollout verification
remain owner actions and the corresponding acceptance checks stay open.

If a rule unintentionally blocks eligible PRs, pause merges and compare the
effective rules, rule history, check sources, and the saved baseline. Correct
the specific configuration if possible. If rollback is authorized, restore
the edited fields from the saved values in the same rulesets, read them back,
and record the change. Keep ordinary merges paused if restoring a bypass or
approval requirement invalidates the intended solo policy. Rehearse again before
reapplying. Revisit approval counts, reviewer roles and bypasses when other
contributors join.
