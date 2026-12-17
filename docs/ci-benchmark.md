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
