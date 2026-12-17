# Documentation selection rehearsal

Selection remains disabled. All nine groups run and Test Summary requires success. No integrity result grants a skip. The December 17 ruleset review found Test Summary on test and main, plus Check for changeset on main. Develop was absent. Recheck all three targets before activation and keep every individually required job running pending separate approval.

## Offline checks

Run `node --test scripts/workflow/{impact,ci-shadow,ci-workflow}.test.mjs` with Node 22 or 24. The fixtures create isolated Git histories and runner events. No hosted jobs are started.

For a captured Groupi PR event in a full checkout at the tested merge, run `node ../trusted/scripts/workflow/ci-docs.mjs --json` with the base revision's scripts, runner event environment and BASE set to the event base SHA. Use the same environment as the shadow planner. The CLI reads Git objects and ignores uncommitted edits.

Only edits to the four plain Markdown guides for Group event applications, persistent forms, persistent lists and polls qualify on an up-to-date test PR. Both Git diffs must match. Other paths, additions, removals, executable modes and symlinks require full coverage. Reaudit portal sources and executable consumers before adopting or changing this list.

The limited integrity check requires a title, plain text and a final newline. It rejects control characters other than line feeds, conflict markers, fenced or indented code, HTML and bracketed links. Unsupported prose fails the rehearsal (1). Unverified comparisons block it (2). Exit 0 also covers out-of-scope changes, so inspect `candidate` explicitly. `fullVerificationRequired` is always true.

## Activation and rollback

1. Collect hosted shadow comparisons for the same base and tested SHA. Resolve all unexplained mismatches. Require a successful dedicated integrity check before any future exclusion. Keep changeset enforcement independent.
2. Use the [baseline method](ci-baseline.md) with the actual job inventory for each cohort. Compare at least 20 comparable successes per side and report documentation median and p95 from creation through completion including queue time against 120 seconds. Local fixture timings cannot establish that target.
3. After separately approved activation, compare the first eligible PR each week with full verification of the same revision. Record proposed exclusions, actual results and run links. Keep eligibility fixed until those comparisons are reviewed.
4. On a hidden failure or stalled required check, suspend selection. Revert the activation commit including all job conditions and summary exemptions together. Verify the workflow fixture still requires nine unconditional groups and strict Test Summary. Run the offline checks above, then obtain fresh full hosted results on the current revision, including applicable changeset checks, before declaring readiness. Preserve the original failed evidence.
