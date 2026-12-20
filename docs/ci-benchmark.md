# Cache and web shard experiments (#555)

## Offline decision

Keep full CI unchanged. At e4120764 the planner assigned 187 tracked web test files to two groups of 93 and 94 (647,052 and 647,374 bytes). This dry run used file size solely to exercise assignment without dependencies. It establishes neither time balance nor execution. There are zero paired CI observations. Median, p95, runner cost, hit rates, Chromium install versus restore, actual coverage and upload equivalence remain unknown. Defer Convex sharding.

Reproduce the dry run from the repository root. At this revision all tracked web test suffixes matched the configured include patterns. For actual trials use measured durations from a full run on each runtime and independently check discovery against the Vitest configuration.

```sh
node --input-type=module <<'JS' | node scripts/workflow/ci-benchmark.mjs --json
import {execFileSync} from 'node:child_process';
import {statSync} from 'node:fs';
const files = execFileSync('git',['ls-files','-z','packages/web'],{encoding:'utf8'})
  .split('\0').filter(file => /\.test\.tsx?$/.test(file));
console.log(JSON.stringify({weights:Object.fromEntries(files.map(file =>
  [file.slice('packages/web/'.length),statSync(file).size]))}));
JS
```

## Comparing evidence

Feed one JSON object on stdin to `node scripts/workflow/ci-benchmark.mjs --json`. See [fixture examples](../scripts/workflow/ci-benchmark.test.mjs) for complete input shapes. The reporter has no network or cache access. It checks receipts supplied by a trusted collector. It cannot authenticate them, inspect archive contents or merge coverage itself.

- Choose one `experiment` (web-shards, turbo or browser), one `changeClass` and a nonempty array of `pairs`. Each pair contains distinct before and after [baseline runs](ci-baseline.md) with matching head_sha, identical runner class and complete successful first attempts. Preserve failures, cancellations and retries in the separate baseline report. Use the original 16-job matrix for controls. Do not mix in scheduling, planning or selective changes.
- Each run carries a web array for Node 22 and 24. Supply actual completed test files relative to packages/web, once each. Each numbered part must include the SHA-256 of its nonempty coverage artifact. Use one part except for the two-part web trial. Record the digest of canonical merged coverage with normalized paths and sorted per-file covered and uncovered locations for all four metrics. Compare against the full run. Require unchanged Vitest thresholds to pass. Verify the existing Node 22 web-coverage upload with web flag and packages/web/coverage/lcov.info and no Node 24 upload.
- For web-shards retain both original web jobs as merge and threshold jobs and count four added jobs named e.g. `Web shard 1 (22)`. Assign the longest files first to the lighter group. Confirm the partition against actual runner reports before accepting results.
- For cache pairs include a cache record. Keep frozen installs and existing pnpm caching. Compare Chromium installation with binary-only restore including fallback, or one deterministic Turbo task with declared inputs and outputs. Use separate cold and warm cohorts, counting warm misses. Report elapsed seconds for both control and trial. Use SHA-256 for all digests. Hash tool versions including browser revision, lockfile, relevant configuration, complete task inputs including nonsecret environment and dependency outputs, and expected output contents separately. Require matching result digest. Include exact Node version, platform with architecture and runner image, task, trust scope and positive epoch. The reported keys fingerprint these receipts offline.
- Isolate cache storage by repository and trust scope. Never restore untrusted writes in privileged jobs. Exclude credentials, browser profiles, cookies, storage state, traces and logs. Discard incomplete or contaminated trials. Disable only the affected cache, increment its epoch and verify a cold miss followed by equivalent results before reuse. To roll back sharding, remove the four shard jobs and restore both complete web commands and original upload. Recheck the full matrix after either rollback.

Require at least 20 pairs per cohort. The comparable flag checks sample size after validation. Inspect queue-inclusive median and p95 alongside runner minutes and hit rate. Retain browser caching only if restore beats installation and retain sharding only if savings justify extra minutes. No automation activates an experiment.

## Local shard trial

Run one target at a time from the root of a trusted, dependency-ready checkout.

```sh
node scripts/workflow/ci-shard-trial.mjs web
node scripts/workflow/ci-shard-trial.mjs convex
```

Each trial runs the entire package, uses observed file durations to plan two
disjoint partitions, then executes both partitions concurrently on one host.
The JSON timings are milliseconds. The trial rejects failed processes and
compares the multiset of file paths, assertion names and outcomes. Web runs
also merge Vitest blobs, enforce the configured coverage floors on the full
and merged results, and compare covered locations for statements, functions
and branch arms. Individual partitions collect V8 coverage with global floors
deferred until the merge. Inspect failed trial reports locally. They can
contain test diagnostics and should stay private.

On macOS with Node 22.23.4, the full web run took 34.327 seconds. The two
partitions took 44.425 and 36.581 seconds in parallel plus 1.263 seconds for
the merge, totaling 45.688 seconds. Both paths passed 1,814 tests across
187 files and met the coverage floors. The merged result missed one branch
arm at `packages/web/components/location-input.tsx:54` compared with the
control. After adding an explicit delayed Maps loading test to exercise both arms,
the full run took 35.280 seconds and the split took 40.063 seconds (38.918
and 31.950 seconds in parallel, then 1.145 seconds to merge). All 1,815
tests across 188 files and the covered source locations matched. Keep the
full web job because the local split was slower.

The first Convex comparison detected a time-dependent case title in the
event write replay suite. Stable labels now identify the malformed and
future key cases while the future key still uses the current time.
The repeat full run took 149.548 seconds. Both partitions finished within
59.404 seconds (59.404 and 59.385 seconds). All 1,691 cases across 195
files matched. Convex uses two workers per process, so the trial can use
four workers in total. Its CI test command does not collect coverage.

These local observations share one Mac with concurrent work. They measure
neither queueing nor independent runner cost, upload parity, or behavior on
Node 24. Keep both full CI jobs pending hosted evidence.
