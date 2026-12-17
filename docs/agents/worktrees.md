# Start or reopen a Groupi worktree

Resolve the issue, PR, owner and intended branch first. Run
`git worktree list --porcelain` from the known Groupi repository. Reuse the
matching checkout when the owner and task agree. Leave other checkouts alone.
For new implementation work, verify the current `test` revision or selected
base against GitHub. Disclose cached-only evidence if offline. Prefer
`codex/<task>` and `~/.codex/worktrees/<task>/groupi` where supported. On a
collision, verify ownership or use a fresh suffix. Keep native paths in place.

## Kickoff

Use an external Node 22 or 24, Git and pinned pnpm on a trusted PATH. Run from
a trusted workspace outside the target. Set `TRUSTED` to the independently
reviewed Groupi tooling checkout, `REPO` to the known repository that owns the
worktree, `TARGET` to its canonical absolute path from the worktree list,
`BRANCH` to the intended task branch and `CLIENT` to the value below.
Do not derive the intended branch or approved SHA from the target.

```bash
COMMON=$(git -C "$REPO" rev-parse --path-format=absolute --git-common-dir)
kickoff=(node "$TRUSTED/scripts/workflow/kickoff.mjs" --client "$CLIENT"
  --checkout "$TARGET" --branch "$BRANCH" --common-dir "$COMMON")
"${kickoff[@]}" --json
```

Use this Bash or Zsh command at creation and on reopen. It runs offline Doctor
and checks for completed setup evidence for this path, repository, branch and
revision. Missing or stale evidence leaves initialization pending (exit 2).
A changed HEAD requires renewed review. For read-only reviews append
`--review` and stop there. Detached reviews can use the trusted Doctor directly
from the checkout. Never install during review.

| Client    | Creation handoff                                                                                                               | Independent rollback                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `codex`   | Attach a Git-created checkout to the thread. Match the Desktop path to the worktree list and run kickoff in the native runner. | Omit the kickoff step from the local environment instructions.                          |
| `cursor`  | The tracked creation command only prints a pending notice. Match the new workspace path and run kickoff externally.            | Remove just the notice from `.cursor/worktrees.json`. Keep automatic installs disabled. |
| `workmux` | Match the selected pane's `pwd -P` to the task checkout. Use kickoff from a trusted terminal before work.                      | Remove only the local kickoff invocation from the workspace routine.                    |
| `t3`      | Keep Supervised permissions. Verify the thread path and run kickoff even if creation actions were skipped.                     | Disable the individual kickoff action or omit the manual step.                          |
| `git`     | After authorized `git worktree add`, select the new path from the worktree list and run kickoff.                               | Omit the manual step.                                                                   |

## Initialize after review

Verify repository identity, ownership, the approved revision and changes to
manifests, lockfiles, hooks, lifecycle and workspace scripts. Keep checkout
code disabled until review is complete. For an authorized implementation task,
set `REVIEWED_SHA` to that independently approved full SHA and run

```bash
"${kickoff[@]}" --initialize --trusted-head "$REVIEWED_SHA" --json
```

This delegates to the shared setup launcher in the trusted workspace. It
checks the target again before installation. A failed install leaves pending
work. Resolve the reported cause, check for an active owner after interruption
and repeat with the same reviewed inputs if still current. For targeted repair,
preview the trusted launcher with `node "$TRUSTED/scripts/workflow/setup.mjs"
repair --only hooks --checkout "$TARGET" --branch "$BRANCH" --common-dir
"$COMMON" --trusted-head "$REVIEWED_SHA" --dry-run`. Choices are `hooks`,
`dependencies` and `configuration`. Remove `--dry-run` only when authorized.

No client receives permission from setup evidence. Avoid automatic creation
actions when intent or trust cannot be independently verified. Rollback leaves
worktrees, branches, dependencies, files and hooks intact.
