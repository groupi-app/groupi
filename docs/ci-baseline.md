# Comprehensive PR verification

## 17 December 2026 baseline

The latest 30 completed comprehensive PR runs from [49863376971](https://github.com/groupi-app/groupi/actions/runs/49863376971) through [50162550373](https://github.com/groupi-app/groupi/actions/runs/50162550373) included 27 complete successes, three failures, zero cancellations and zero retries. Across the 27 successes, queue-inclusive median was 571 seconds and p95 was 673 seconds. Runner minutes had a median of 39 and p95 of 42.5.

- [Web tests on Node 22](https://github.com/groupi-app/groupi/actions/runs/50158297949) failed at 294 seconds.
- [Mobile tests on Node 22](https://github.com/groupi-app/groupi/actions/runs/49868169041) failed at 231 seconds.
- [Chromium installation](https://github.com/groupi-app/groupi/actions/runs/49863376971) failed at 67 seconds.

These are step timestamps across mixed PR changes. Diagnostic usability, cache hits, per-change-class comparability and post-change timing remain unverified. No speedup is established.

## Reproduce the baseline

Run from the repository root with read access through GitHub CLI. This reads completed runs without starting any. Capture the before cohort prior to rollout. For a comparison, pass both arrays as `{before, after}` on stdin to the same reporter. Keep cohorts disjoint, limit each to one change class and workflow variant, and check runner and test equivalence before interpreting the sample threshold.

```sh
node --input-type=module <<'EOF' | node scripts/workflow/ci-baseline.mjs --json
import {execFileSync} from 'node:child_process';
const get=path=>JSON.parse(execFileSync('gh',['api','repos/groupi-app/groupi/actions/'+path],{maxBuffer:8000000}));
const before=get('workflows/test.yml/runs?event=pull_request&status=completed&per_page=30').workflow_runs;
for (const run of before) run.jobs=get('runs/'+run.id+'/jobs?per_page=100').jobs;
console.log(JSON.stringify({before}));
EOF
```

Count successful first attempts with all 16 original jobs, including Test Summary. The baseline reporter also accepts the shadow workflow with those same 16 jobs plus one successful Shadow selection job. Include its runner time and keep the two workflow variants in separate cohorts. Paired benchmarks retain their exact control and trial job lists. Measure from creation to final update, including queue time. Sum job intervals for runner minutes, independent of billing rounding. Use the middle two observations for even medians and nearest rank for p95. Reruns can contain only a subset of jobs and retain the original creation timestamp. Count extra attempts separately. Cancellations reflect the latest conclusion. Cache hits require additional log evidence.

First failures use the earliest failed step completion outside Test Summary. Inspect linked diagnostics for actionability before claiming the three-minute target. Require at least 20 comparable successes per side and a median under 420 seconds for the speed target.

## Dependency audit and rollback

At `8f422895dc0f0d931597451bfa7256fd53c3ed9c`, shared and web tests upload coverage to Codecov. Browser history publishes its own evidence. Builds and quality each check out source independently and install with a frozen lockfile. Neither downloads artifacts or reads upstream outputs. The build job still compiles shared, checks its packed distribution and builds web in that order. Quality verifies workspace source resolution and provisions Python itself.

Revert the matching scheduling assertions in `scripts/workflow/ci-workflow.test.mjs` alongside the workflow. Restore `needs: [test-shared, test-web]` under both jobs and remove the workflow concurrency block if runner contention, lost checks or unexpected cancellations occur. Recheck the complete matrix and strict summary on the current revision. Keep the staging qualification observer on independent push completions.
