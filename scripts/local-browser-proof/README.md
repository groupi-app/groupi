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

Record five successful first-attempt Chromium dispatches before recording
three successful first-attempt desktop dispatches. All three browser receipts
must pass for a desktop dispatch. Run each failure scenario separately. The
cancellation scenario sends TERM to the shell supervisor. Test GitHub
cancellation separately to establish receipt retention on actual cancellation.
Missing or incomplete receipts fail the proof.

The receipt records wall time, startup time and available disk. Compare actual
runner usage against repository quota before scheduling regular runs. These
feasibility runs cannot qualify a release. If the runtime fails offline, first
test a compatible pinned backend on the same runner.

On Linux, commit the changes, then run
`PROOF_RECEIPT=/tmp/groupi-proof.json bash scripts/local-browser-proof/run.sh chromium normal`.
Check the receipt contract with
`node --test scripts/local-browser-proof/receipt.test.mjs`.
