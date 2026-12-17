# Groupi Script Policy

Use this policy to choose safe validation commands. Exact script definitions live in [root package.json](../../package.json) and each package's manifest; inspect those instead of copying command expansions into documentation.

## Table of Contents

- [Runtime boundaries](#runtime-boundaries)
- [Validation commands](#validation-commands)
- [Changesets and releases](#changesets-and-releases)

## Runtime boundaries

The [command policy](command-policy.json) and [classifier](../../scripts/workflow/policy.mjs) govern repository scripts. The tooling owner and security reviewer maintain both. Use the stricter rule if guidance conflicts. Stop the affected action for review.

Local servers, builds, starts and previews remain blocked until reviewed isolation, ownership and shutdown controls land. Use existing verified endpoints within scope. Convex dev and deploy remain blocked. Other remote changes, provisioning, publication and merge require explicit authorization for that effect and target. Confirm trust and scope before dependency setup, hook installation or formatting. Cleanup needs separate approval and revalidation.

Use native enforcement whenever sandbox, hooks or approval apply. Never reroute through Rex or another terminal to evade a decision. Inspect scripts, nested commands, aliases and workspace paths first. A checkout cannot establish its own trust.

Run `node scripts/workflow/policy.mjs --json` from the trusted root for parity, or append `--command 'pnpm check'` to classify a literal command. Only allow means ordinary validation. Other outcomes stop execution. The classifier follows simple pnpm and Turbo calls into manifests and recognizes reviewed leaf commands. Unsupported shell syntax, overrides and unresolved effects need review. Inspect underlying code and tools independently.

- `pnpm check` → **allow**
- `pnpm test:run` → **allow**
- `pnpm run preview` → **runtime**
- `pnpm run convex:deploy` → **remote**
- `pnpm run unknown` → **review**
- `yarn` → **prohibited**

The Codex PreToolUse Bash matcher is configured only. The fixture suite exercises the Python guard directly. Native interception on individual clients, including other tool names and terminals, remains unverified. Record observed, configured only or unavailable per client. Shell matching is defense in depth and cannot resolve arbitrary shell programs. Roll back the policy, docs and hook together.

A server's availability is evidence to establish, not an assumption. Follow [runtime readiness](../../docs/agents/workflow.md#runtime-readiness) at feature kickoff and before browser/native verification. Local runtime or hosted preview authorization does not authorize a production deployment or provisioning accounts/credentials outside the agreed scope. Other documents' server-start examples do not override this policy.

## Validation commands

| Purpose                        | Command                                                                     |
| ------------------------------ | --------------------------------------------------------------------------- |
| Lint, TypeScript, formatting   | `pnpm check`                                                                |
| All tests once                 | `pnpm test:run`                                                             |
| One platform/domain            | `pnpm test:convex`, `pnpm test:web`, `pnpm test:shared`, `pnpm test:mobile` |
| Coverage                       | `pnpm test:coverage` or package coverage script from its manifest           |
| Regenerate Convex declarations | `pnpm generate`                                                             |
| Lint fixes / token checks      | `pnpm lint:fix` / `pnpm lint:tokens`                                        |
| Formatting                     | `pnpm exec prettier --write <changed-files>`                                |

Run `pnpm generate` after schema, function signature, or function name changes; generate from the combined source when integrating branches. Prefer targeted behavioral tests during development, then required checks before handoff. Use one-shot commands instead of watch scripts (`test`, `test:watch`). Record failed, skipped, and unavailable checks distinctly from passing checks.

`pnpm format` writes across the repository: use targeted formatting in shared checkouts. `clean` and `clean:deps` remove dependencies/artifacts and reinstall; inspect their definitions and preserve other workers' work before considering them. `prepare` installs Husky hooks and normally runs during dependency installation.

## Changesets and releases

Follow [changeset approval](../../docs/agents/workflow.md#changeset-approval) for one reviewable batch, then [changeset mechanics](../../docs/changesets.md) for package selection and creation. Features, user-visible fixes, and breaking changes need a changeset; docs, tests, CI/tooling, and refactors without user impact do not. Create one per feature/fix, not per commit.

The pre-push hook and CI enforce changesets. For work that legitimately needs none, the documented bypasses are `SKIP_CHANGESET=1 git push` locally and the `skip-changeset` PR label in CI. Prefer the targeted bypass to `--no-verify`, which disables all hooks. See [enforcement details](../../docs/changesets.md#enforcement-mechanisms).

`pnpm changeset:status` inspects pending releases; `pnpm commit` provides the conventional-commit helper. Versioning/release scripts consume changesets and modify versions/changelogs (and may commit); they are release operations, not verification steps. Inspect the manifest and follow the authorized release scope, including [CLI release policy](../../docs/cli-release.md), before using them.

## Workspace source and packaging

Applications and checks consume shared TypeScript through package exports. Run
`pnpm check:workspace-source` to verify resolution without compiling shared.
Use `pnpm generate` for canonical Convex contracts; its wrapper anchors the CLI
at the repository root even when a package invokes it.

Distribution uses pnpm publication overrides. CI compiles shared, runs `pnpm
pack`, and passes the tarball to `scripts/check-shared-package.mjs` to verify
compiled exports. Agents validate source with permitted checks and leave this
compilation to CI under the build restrictions above.
