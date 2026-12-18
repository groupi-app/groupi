# Timing routine PR verification

Measure elapsed time from PR creation (or a new head push) to the last active
check and Vercel preview on that revision. Report queue time separately from
execution and keep failures and reruns visible. For an initial comparison use
[PR 563](https://github.com/groupi-app/groupi/pull/563), head `8f628c2d`,
which took 19m51s. Browser verification took 19m46s, CLI checks 12m28s,
comprehensive CI 6m36s and the Vercel status interval 6m29s. These overlap.
The goal is under 12 minutes. A single run cannot establish sustained savings.

## Browser execution

On PRs the three desktop browsers each use three independent Linux jobs.
Each stack retains a single Playwright worker, its own egress checks,
backend, fixture credentials, delivery capture and teardown. Every stack
discovers the full project before applying its filter.

| Job     | Selection                                                               | Cases per project at baseline |
| ------- | ----------------------------------------------------------------------- | ----------------------------: |
| Desktop | Shared content except narrow drawer, then authentication                |                        2 + 19 |
| Narrow  | Shared content with narrow drawer, then accessibility                   |                        2 + 23 |
| Events  | Remaining journeys including realtime and invitations, then permissions |                        15 + 2 |

WebKit swaps authentication and permissions between the desktop and events
jobs, giving them 4 and 34 cases respectively at baseline. This moves the
longer authentication checks off the slower desktop shared-content runner.

Each job runs two fresh stacks. Complementary Playwright title filters split
the shared-content file across two runners. Counts describe the baseline only.
The image installs root tooling and the web and Convex dependency trees
from the frozen workspace lockfile, including shared code.

Only the job-local image can be reused between stacks. Check its source
revision and immutable ID before reuse. Remove the temporary tag before
emitting results. Never export candidate images, browser profiles, secrets,
volumes, package caches or build outputs to another browser runner.
Preparation overlaps the pinned backend download with the candidate build.

The browser's existing verify job combines bounded job outputs from all three
jobs. It checks receipt schema, source, project, unique stack attempts,
identical full inventories, disjoint selections, complete union and safety
flags before the existing exception and diagnostic policy runs. Missing or
suppressed outputs block a clean result. A partial runner outage requires
investigation. Only an all-runner probe failure can enter the existing
infrastructure retry path. Staging pushes, manual runs and infrastructure
retries retain sequential execution. The per-browser receipt times sum the
work across stacks. Use Actions timestamps for elapsed time.

The extra Linux runners can increase queueing and compute consumption.
Compare the critical path and total runner seconds. If either becomes
unacceptable, restore the previous isolated-browser-project workflow and
remove the lane workflow together. The one-argument suite command retains
the original serial partition plan. These candidate reports remain advisory
under the [evidence trust decision](trusted-github-verification-evidence.md).

## Other checks

On PRs, stagger the two Node versions for each short SDK, portal, shared
and mobile matrix. Both versions run even if one fails. These limits reduce
simultaneous requests by four without reserving capacity or coupling the
nine independent test groups.

Request macOS first and keep independent Linux, Windows and macOS jobs on
Node 22 and 24. The frozen CLI install includes root tooling, the CLI and
Convex workspaces and their dependency closures. Confirm all six installed
package checks and the native credential-store checks on hosted runners.
Ordering the matrix cannot reserve a runner. Restore the full install and
prior cache key together if a dependency is missing.

Keep all comprehensive checks. The [changeset comparison](changesets.md)
and CI selection use the PR base's reviewed event parser, so verify the new
parser on a subsequent PR after integration. Confirm a real comparison in
the log even when the advisory job is green. Keep [shard trials](ci-benchmark.md)
separate from the enforced coverage and upload jobs.
