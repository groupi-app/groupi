# Changesets Guide

Versioning, release notes, and changeset checks for the Groupi monorepo.

## Table of Contents

- [Overview](#overview)
- [When to Create a Changeset](#when-to-create-a-changeset)
- [Creating a Changeset](#creating-a-changeset)
- [Enforcement Mechanisms](#enforcement-mechanisms)
- [Skipping Changeset Checks](#skipping-changeset-checks)
- [How Releases Work](#how-releases-work)
- [AI Agent Rules](#ai-agent-rules)
- [Common Scenarios](#common-scenarios)
- [Troubleshooting](#troubleshooting)

## Overview

Groupi uses [Changesets](https://github.com/changesets/changesets) to:

1. Track what changed between releases
2. Determine version bumps (patch/minor/major)
3. Generate CHANGELOG entries automatically
4. Coordinate versioning across the monorepo

The web, mobile, shared, and Convex packages retain their **linked** version group.
`@groupi/cli` versions independently. Select only the packages changed by a
changeset; a CLI-only release must not bump the application group. Public access
is set on the CLI package alone; the workspace default remains restricted.
See [CLI release verification](cli-release.md) for the separate, manually gated
publication process.

## When to Create a Changeset

| Change Type                      | Needs Changeset? | Example                      |
| -------------------------------- | ---------------- | ---------------------------- |
| New feature                      | Yes              | Adding dark mode             |
| Bug fix                          | Yes              | Fixing login redirect        |
| Breaking change                  | Yes              | Changing API response format |
| Performance improvement          | Yes              | Optimizing database queries  |
| Refactoring (no behavior change) | No               | Renaming internal variables  |
| Documentation only               | No               | Updating README              |
| CI/tooling changes               | No               | Adding new lint rule         |
| Test additions                   | No               | Adding missing tests         |
| Dependency updates (internal)    | No               | Bumping dev dependencies     |
| Dependency updates (user-facing) | Maybe            | Upgrading React version      |

**Rule of thumb:** If a user would notice the change, create a changeset.

## Creating a Changeset

### Interactive Method (Recommended)

```bash
pnpm changeset
```

This prompts you to:

1. **Select packages** - Use arrow keys and space to select affected packages
2. **Choose bump type**:
   - `patch` (0.0.X) - Bug fixes, minor improvements
   - `minor` (0.X.0) - New features, backwards compatible
   - `major` (X.0.0) - Breaking changes
3. **Write summary** - This appears in the CHANGELOG

### Example Session

```text
$ pnpm changeset

Which packages would you like to include?
  ◯ @groupi/convex
  ◉ @groupi/web
  ◯ @groupi/shared
  ◯ @groupi/mobile

Which packages should have a major bump?
  (none selected)

Which packages should have a minor bump?
  ◉ @groupi/web

Please enter a summary for this change:
  Add dark mode toggle to settings page

Summary: Add dark mode toggle to settings page
```

This creates a file like `.changeset/happy-pandas-dance.md`:

```markdown
---
'@groupi/web': minor
---

Add dark mode toggle to settings page
```

### Manual Method

Create a file in `.changeset/` with a random name (e.g., `.changeset/my-change.md`):

```markdown
---
'@groupi/web': patch
'@groupi/shared': patch
---

Fix event date formatting in UTC timezones
```

## Branch-aware advice and batch review

Run `node scripts/workflow/changeset-check.mjs --json` to compare the working tree with the local
merge base of `test`. Use `--target main` for a confirmed hotfix or promotion,
or `--target develop` for a task targeting develop. Local refs may be stale.
The report lists the revisions, linked groups, affected packages, exempt paths
and reasons, unresolved paths, and missing or malformed notes. Check that each
summary covers its feature. A linked group still needs explicit selections for
the packages with changes. Review mixed work separately.

Prepare a JSON array outside the checkout, with one entry per feature or fix.
For example, a batch could contain both of these choices.

```json
[
  {
    "summary": "Fix event date formatting in UTC.",
    "releases": { "@groupi/web": "patch" }
  },
  {
    "summary": "Add weekly reminder scheduling.",
    "releases": { "@groupi/shared": "minor", "@groupi/mobile": "minor" }
  }
]
```

1. Run `node scripts/workflow/changeset-check.mjs --proposals /path/to/batch.json --json`. Present
   `batch.pending` together and get explicit confirmation of the exact choices.
2. Only after confirmation, repeat with `--record-confirmation DIGEST` using
   `batch.digest`. Review again if the digest changed. The private receipt in
   `$XDG_STATE_HOME/groupi/changesets` (default `~/.local/state/groupi/changesets`)
   stores hashes. It helps recall unchanged choices and grants no authority.
   Recheck instructions and any revocations before acting.
3. After approval, use `pnpm changeset` per approved choice and check the
   resulting files. The comparison never creates notes. Missing notes continue
   to fail even after confirmation. Exit 1 indicates a failed check, 2 a
   blocked comparison and 3 an internal error.

The Stop hook advises once per material change. The push advisory reads each
nondeleted Git ref tuple independently and ignores working-only notes. CI uses
the runner event for PRs to test, develop and main. Its snapshot binds the
checkout to the exact head or merge parents and cannot establish later remote
freshness. The checked-out commit must equal the runner's `GITHUB_SHA`.
A merge must have exactly two parents in order, the event base and head.
That check lets the planner and changeset checker recover when the event's
`merge_commit_sha` is absent or stale. Malformed hints, conflicting parents
and checkout mismatches block the comparison and retain full CI coverage.

Same-repository promotions retain accumulated notes. The GitHub
Actions version PR can consume existing notes for matching version-only bumps.
Unexpected release edits still require review.

## Enforcement Mechanisms

### Shadow comparison and activation

The default is `shadow`. The existing hook checks against origin/main and can
accept inherited notes or skip branches by name. The existing CI gate runs
`pnpm changeset status --since=origin/main` on main unless labeled. The
branch-aware report runs alongside both. On the first rollout to a base without
the checker, CI may report a missing script. Treat that as missing evidence.

Before activation, compare hook and CI results for the same revisions and note
any differences from legacy outcomes. Include a test feature, main hotfix,
promotion with accumulated notes, and an actual Version Packages PR. Check
that the bot identity, consumed notes and version changes match. Unexpected
manifest changes, lockfiles or unclassified edits need investigation before
switching. Never infer parity from a skipped legacy check. Confirm the target
has the trusted checker and complete history. Verify repository protections
for workflow edits and required checks separately. A PR workflow can itself
be changed by the PR. Preserve Test Summary on test and main and Check for
changeset on main. Verify develop exists before relying on it.

After live parity and rollout approval, set the Actions repository variable
`GROUPI_CHANGESET_MODE` to `enforce` and pair it with
`git config --local groupi.changesetMode enforce` in each participating clone
(shared by its worktrees). Rerun checks and verify the mode. CI runs the
base revision's checker against the candidate checkout before any package
installation. In enforcement mode it uses no PR-supplied dependencies.
Feature pushes default to test. Set `GROUPI_CHANGESET_TARGET=main` for a
confirmed hotfix or promotion. Direct pushes to test, develop or main use the
destination and require the local base to match the remote tuple.

**Rollback** both controls to `shadow` and rerun checks. For a code regression
restore `.husky/pre-push` and `.github/workflows/changeset-check.yml` together
from the last reviewed advisory revision in a corrective PR. Leave
`.changeset/`, private approval receipts, labels and authorization records
intact. Run `node --test scripts/workflow/changeset-check.test.mjs` to exercise
rollback and reactivation with the same note and approval.

## Skipping Changeset Checks

Only use an authorized exemption for work without independent user impact.
Record the reason and scope on the PR. In shadow mode the legacy hook still
recognizes `SKIP_CHANGESET=1` and legacy CI recognizes `skip-changeset`.

In enforcement mode a local exception requires both `SKIP_CHANGESET=1` and
`CHANGESET_REASON` for the push. It grants no CI exception. For CI, a
maintainer must authorize the `skip-changeset` label and set the repository
variable `GROUPI_CHANGESET_EXEMPTION` to a matching JSON grant, for example
`{"pr":42,"target":"main","head":"<full head SHA>","reason":"Internal refactor"}`.
Keep variable access restricted to trusted maintainers. Use a public reason.
Rerun the check after setting it. Clear the grant after use. A changed head
or target needs renewed authorization. Only missing package coverage can be
waived. Malformed notes, unknown impact and invalid history still block.

## How Releases Work

### Automated Flow

1. **Developer creates PR** with changeset file
2. **PR gets reviewed and merged** to `main`
3. **GitHub Action runs** and creates a "Version Packages" PR
4. **Maintainer merges** the version PR
5. **Packages are versioned** and CHANGELOG is updated

### Version PR Contents

The automated "Version Packages" PR includes:

- Version bumps in all `package.json` files
- Updated `CHANGELOG.md` files
- Removal of consumed changeset files

### Commit Message Format

Version commits use: `chore(release): version packages`

This is enforced in `commitlint.config.js` with the `release` scope.

## AI Agent Rules

### Do NOT Auto-Create Changesets

AI agents must NOT create changeset files automatically. The summary should reflect the developer's intent, not be generated.

**Correct behavior:**

```text
After completing a user-facing change, remind the user:

"This is a user-facing change. Run `pnpm changeset` to create a changeset
describing what changed for the CHANGELOG."
```

### When to Remind

Remind the user to create a changeset when:

- Adding a new feature
- Fixing a bug
- Making a breaking change
- Any change a user would notice

### When NOT to Remind

Don't mention changesets for:

- Documentation updates
- Test additions
- Refactoring without behavior change
- CI/tooling changes
- Reading/exploring code

### Checking Status

AI agents can check changeset status:

```bash
pnpm changeset:status
```

This shows pending changesets and what versions would bump.

## Common Scenarios

### Scenario 1: Simple Bug Fix

```bash
# 1. Make your fix
git checkout -b fix/login-redirect

# 2. Create changeset
pnpm changeset
# Select: @groupi/web
# Bump: patch
# Summary: Fix redirect loop on login page

# 3. Commit and push
git add .
git commit -m "fix(web): correct login redirect logic"
git push
```

### Scenario 2: Multi-Package Feature

```bash
# 1. Implement feature across packages
pnpm changeset
# Select: @groupi/web, @groupi/shared, @groupi/convex
# Bump: minor (for @groupi/web), patch (for others)
# Summary: Add real-time notifications for event updates
```

### Scenario 3: Breaking Change

```bash
pnpm changeset
# Select: @groupi/convex
# Bump: major
# Summary: BREAKING: Change event API response format

# Include migration notes in description
```

### Scenario 4: Documentation Only

Review the reported exemption for documentation. Keep the hook enabled.

### Scenario 5: Refactoring

```bash
# Internal refactoring without behavior change
SKIP_CHANGESET=1 CHANGESET_REASON="Internal refactor of test helpers" git push
```

## Troubleshooting

### "No changeset found" Error

**Problem:** Pre-push hook or CI fails with missing changeset.

**Solutions:**

1. Create a changeset: `pnpm changeset`
2. For work without user impact, follow [Skipping Changeset Checks](#skipping-changeset-checks).

### Changeset Not Being Detected

**Problem:** You created a changeset but the check still fails.

**Check:**

1. File is in `.changeset/` directory
2. File has `.md` extension
3. File is committed (not just staged)
4. File is not named `README.md` or `config.json`

### Wrong Package Selected

**Problem:** Selected wrong package in changeset.

**Fix:** Edit the changeset file directly:

```markdown
---
'@groupi/web': minor # Change this line
---

Your summary here
```

### Multiple Changesets

**Problem:** Multiple changes need different descriptions.

**Solution:** Create multiple changeset files. Each becomes a separate CHANGELOG entry.

```bash
pnpm changeset  # First change
pnpm changeset  # Second change
```

### Viewing Pending Changes

```bash
pnpm changeset:status
```

Shows:

- Which packages have changesets
- What version bumps are pending
- Summary of all changes

## Quick Reference

| Command                 | Purpose                 |
| ----------------------- | ----------------------- |
| `pnpm changeset`        | Create a new changeset  |
| `pnpm changeset:status` | View pending changesets |
