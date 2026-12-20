# Local browser feasibility proof

Dispatch **Local browser feasibility proof** for a reviewed revision and select
Chromium or the desktop matrix. A pull request against `test` that changes the
harness runs one Chromium proof. Jobs use Ubuntu, Docker, Node, jq and OpenSSL.
The workflow has read-only repository permissions and checkout credentials are
removed before execution. The build phase can download dependencies and assets.

Each job archives its immutable source, builds a production web bundle and
creates a fresh SQLite Convex instance. During runtime, Docker gives the
backend, web and Playwright a shared network namespace with loopback only. No
ports are published and no credentials or Docker sockets are mounted from the
runner. The reviewed supervisor script runs in a digest-pinned tool image. The
candidate produces a JSON bundle using a placeholder credential. The supervisor
supplies the real Convex admin key only for local provisioning and receipt
checks. Web and Playwright receive temporary fixture credentials. A pull
request can change the harness itself, so these receipts are insufficient as
trusted release evidence. A dedicated Playwright config excludes this feasibility journey
from the regular suite.

### Hosted feasibility series

Before this workflow reaches the default branch, an organization member,
owner or repository administrator can edit the body of their own
same-repository PR against `test` that changes the harness. Add this exact line
once:

```html
<!-- run-local-browser-feasibility -->
```

The body edit starts a series only when the previous body had no marker and
current GitHub metadata matches the original author, head, base and exact body.
A checkout-free job uses the built-in token with pull-request read access to
fetch this metadata. If GitHub does not show organization membership, it checks
that the same author has repository administrator authority. The series stops
if either required lookup fails and reports the HTTP status or transport failure.
Ordinary pushes and smoke reruns still run one Chromium proof. To start a new
series, remove the marker and add it back after the prior series finishes.

The series tests the immutable merge revision. It starts with five consecutive
Chromium attempts on one runner. Docker may reuse immutable build layers there.
Every attempt creates its own containers, network namespace, credentials and
SQLite state. Three desktop rounds follow in order, with fresh Chromium,
Firefox and WebKit jobs running in parallel within each round. A failed attempt
or missing receipt blocks the next round. A series rerun cannot count as a new
first attempt.

The last round is followed by separate application, backend and supervisor
cancellation drills. The cancellation drill sends TERM to the shell supervisor.
Testing receipt retention after actual GitHub cancellation remains separate.

A series has at most 17 proof attempts, each capped at 12 minutes. The first
job allows 65 minutes for five sequential attempts. Each desktop or drill job
allows 15 minutes. Along with the browser proofs, retain each numbered receipt
and the run link. Identify a receipt by run ID, attempt, stage, browser, scenario
and receipt number. Multiple copies of a receipt count once. These receipts do not
count toward release qualification.

The receipt records wall time, startup time and available disk. Compare actual
runner usage against repository quota before scheduling regular runs. These
feasibility runs cannot qualify a release. If the runtime fails offline, first
test a compatible pinned backend on the same runner.

On Linux, commit the changes, then run
`PROOF_RECEIPT=/tmp/groupi-proof.json bash scripts/local-browser-proof/run.sh chromium normal`.
Check the receipt and batch contracts with
`node --test scripts/local-browser-proof/{receipt,batch}.test.mjs`.

## Full suite observations

**Isolated browser suite** runs the three desktop projects on PRs to `test`
and `main` and on pushes to `test`. Pushes to `test` also run the two advisory
mobile emulations. Dispatch with a full commit SHA that contains this harness,
and choose the desktop matrix, all projects, or one project. Manual attempts
and mobile emulations carry the diagnostic-only flag. The fast CI workflow
runs independently.

Each job compares Playwright's list-only inventory to the completed attempts
from the same checkout and project. Skips, missing cases, and recovered passes
fail the desktop observation. The fixtures populate synthetic data and use
fresh fixture attempts and sessions on retries. The receipt exposes case ID
hashes and outcome enums. Playwright output, auth state, network traffic,
screenshots, traces and video are excluded from the artifact.

Each resulting `groupi-browser.json` is an untrusted candidate observation
with `releaseEligible: false`. A trusted consumer must independently resolve
the expected source, inventory, workflow, and result before using it as
release evidence. Missing receipts or unconfirmed cleanup require a fresh
attempt. Actual hosted cancellation and artifact retention need verification
on GitHub; runner disposal is the containment fallback.

Verify the contract locally with
`node --test scripts/local-browser-proof/{receipt,suite-report}.test.mjs`.
On Linux with Docker, run the suite from a committed source via
`bash scripts/local-browser-proof/run.sh chromium normal suite`.

### Failure diagnostics and temporary browser exceptions

The browser workflow retains the first receipt and the reporter records each
attempt as it ends. A recovered test is a flake, including when the job later
fails a cleanup check. A confirmed Docker runner failure before candidate code
runs receives one fresh runner. Investigate absent, ambiguous, or incomplete
evidence before starting another attempt.

CI publishes allowlisted receipt fields and fixed error categories. Test output,
screenshots, traces, and video are disabled for routine CI. Controlled trace or
post-auth screenshot collection requires a separate reviewed diagnostic session
and manual redaction. Inspect the generated receipt for timings, isolation,
delivery capture, cleanup, and per-case attempts. Passing receipts expire in
seven days. Failing and flaky receipts expire in fourteen days.

The default-branch reporter uses first-attempt receipts from same-repository
pushes to `test`. The `workflow_run` and scheduled triggers activate after
`.github/workflows/browser-flake-issues.yml` and its reporter script reach the
repository default branch. It summarizes recurring failures by case ID, browser,
and sanitized failure category (`failed` or `timedOut`) when two distinct runs
within seven days report the same flake. Individual job summaries include the
first observed flake and the advisory target below 1%.

Candidate code can produce receipts, so the reporting workflow has read-only
permissions. Automatic issue creation and state changes require an independent
protected observation and a separately identified writer. Only conclusive
passing observations from that protected source can count toward ten
consecutive clean executions.

The code owner records an explicit approval in
`.github/browser-exceptions.json` on the default branch before relying on it.
Only reviewed product cases in `productCases` qualify. Each exception includes
`caseId`, `browser`, `issue`, `owner`, `category`, `reason`,
`alternativeCoverage`, `approvedAt`, and `expiresAt`. Record why alternate
coverage is infeasible if needed. Expiry can be at most fourteen days from
approval. Safety cases belong in `safetyCases` and cannot be excepted. Skips
require an approval and a successful Playwright process exit.
