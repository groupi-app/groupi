# Disposable browser previews

Use the worker on a trusted Linux host that can reach Convex, Vercel and GitHub.
Keep a single durable state directory across requests and runner restarts. The
worker uses Linux `flock` to serialize provider operations and SQLite WAL to
record ownership. Browser jobs receive only their temporary fixture credential
and the exact pair of origins. The provisioning host must never execute or pass
provider credentials to an arbitrary PR checkout.

## Setup

Use Node 24, Git, Docker and util-linux. Set
`GROUPI_VERIFICATION_CONFIG` to an absolute path to a private JSON file with the
following keys.

- `repository` points to a trusted Git mirror containing the requested commits.
- `stateDirectory` points to a persistent local filesystem directory owned by the worker.
- `projects.backend` is the numeric Convex project ID as a string.
- `projects.web`, `teamId`, and `webName` identify the Vercel project and team.
- `repositoryId` is the GitHub repository's numeric ID as a string.
- `sandbox.image` is the reviewed image's fully qualified digest reference.
- `sandbox.network` is a dedicated bridge named `groupi-verification-*`.

Build the sandbox from the trusted checkout and publish it to a registry the
runner can pull from. Set `BASE_IMAGE` to a reviewed Debian Bookworm Node 22
image digest and `SANDBOX_TAG` to the registry tag for the resulting image.

```sh
docker build --build-arg BASE_IMAGE="$BASE_IMAGE" -f scripts/browser-verification/Sandbox.Dockerfile -t "$SANDBOX_TAG" .
docker push "$SANDBOX_TAG"
docker pull "$SANDBOX_DIGEST"
docker network create groupi-verification-egress
```

Set `SANDBOX_DIGEST` to the pushed digest reference, and configure the worker to
use it without pulling during a run. Use a dedicated Linux host with Docker's
default confinement and no TCP Docker API. Apply network policy to the named
bridge before enabling the worker. Block access from the bridge to the host,
local and private networks, cloud metadata endpoints, and other candidate
containers. Permit the package and browser registries and the disposable
provider endpoints needed by the jobs. Verify those rules from the bridge after
host reboots. Candidate processes receive source over stdin and have private
PID and filesystem namespaces. The container has no host mounts, runs without
capabilities, and has a read-only image plus private temporary storage.
The deployment sandbox uses the image's pinned Convex CLI and receives only
the short-lived deploy key for its exact backend. Browser sandboxes receive
only the disposable fixture key and origins. They run the test harness at the
trusted worker checkout revision against the candidate services. For each
browser the harness must report every journey from its own Playwright list and
exit successfully. Add or update journeys through the protected worker checkout
before relying on them in candidate reports. Reports record both the deployed
candidate revision and the tested harness revision. Configure a host timer to remove
stale `groupi-candidate-*` containers after an abrupt coordinator termination.
Missing sandbox configuration or container execution fails verification.

Use separate disposable projects with no real data, no production credentials,
no attached delivery integrations and no shared environment variables. Configure
the Vercel Git link with a production branch other than `test`, disable ordinary
Git-triggered deployments on the disposable project, and make the unique
generated preview URLs reachable to the browser workers without a shared
protection bypass secret. Keep the normal preview and production build paths
out of the provisioning worker.

Store `GROUPI_DISPOSABLE_CONVEX_TOKEN` and
`GROUPI_DISPOSABLE_VERCEL_TOKEN` in the host's private service environment. Use
dedicated identities scoped to the disposable projects or a disposable team
when a provider requires team scope. Convex must allow deployment creation,
inventory, deploy-key management and deployment API calls. Preserve a randomly
generated 32-byte hex `GROUPI_DISPOSABLE_FIXTURE_SEED` until all outstanding
runs retire. The seed derives separate per-run fixture and auth credentials.

## Operations

Invoke `scripts/browser-verification/worker.sh` from the trusted checkout.

- `admit /absolute/private/request.json` registers a trusted trigger containing
  `id`, `kind` (`staging` or `candidate`), an exact 40-character `revision`
  and, for staging, a monotonically increasing integer `generation`.
  The caller must authenticate the original event, reject events from the
  disposable project and validate the source before it writes this file.
- `provision RUN_ID /absolute/private/pair.json` reserves capacity, creates the
  services and writes the private handoff file only after verification. Treat
  a queued result as pending and retry the same run ID. Keep the handoff
  out of logs and artifacts and remove it after use.
- `finish RUN_ID` retires fixtures, revokes credentials, deletes both
  resources, rereads provider control planes and persists a cleanup receipt.
  Call it in the browser coordinator's completion and cancellation paths.
- `sweep` retries incomplete cleanup and retires expired runs. Configure an
  independent host timer every 30 minutes with the same configuration,
  permissions and persistent directory. Convex native expiry is a secondary
  limit with a grace period for independent retirement.

The two-hour lease begins before the first create request. If a create response
is lost, recovery searches the dedicated projects using the durable owner
identifier. If it finds no matching resource and cannot rule out a late create,
cleanup stays unconfirmed. Investigate this through provider audit records.
Never clear the pending record or issue a successful verification result based
on elapsed time alone. A confirmed receipt has the run ID, exact revision,
resource IDs when acquired, confirmation time and a digest of the control-plane
absence checks. Operators can independently recheck the provider project and
deployment IDs against this receipt.

Local tests exercise the lifecycle and failure paths. Hosted activation requires
a protected event source, dedicated credentials and projects, the independent
sweep timer and one observed disposable lifecycle. A test double does not
establish hosted provisioning or cleanup.

## GitHub observation

Before setting the repository variable `GROUPI_BROWSER_OBSERVATION_ENABLED` to
`true`, create the `groupi-browser-observation` runner group and restrict access
to `groupi-app/groupi/.github/workflows/browser-observation-worker.yml@refs/heads/main`.
The event workflow calls the reusable worker explicitly at `main`, including
when GitHub loads the event workflow at the staging deployment commit.
Use a single dedicated runner with the sandbox setup above. Keep `main`, `test`, and `verification-candidate` protected. Restrict candidate ref updates to maintainers authorized to approve release source. The
runner service and independent sweep timer need the private configuration and
disposable provider credentials. Verify the staging integration's deployment and
status publisher IDs, set `GROUPI_STAGING_DEPLOYMENT_ACTOR_ID` to their shared
numeric actor ID. Verify the source and cleanup evidence on an explicit
disposable run before enabling automatic observation.

The GitHub trigger accepts a successful non-production status for the staging
alias or a Groupi Vercel deployment URL. The protected worker reads
`https://test.groupi.gg/.well-known/e2e-config.json` directly, without redirects.
It never fetches the URL supplied by the event. The manifest must identify
the current protected `test` revision, the preview environment and the reviewed
staging backend. For a generated URL, its origin must exactly match the
manifest's `deploymentHost` written from Vercel's `VERCEL_URL`. A branch URL,
another project's preview, or another deployment of the same commit cannot
substitute for that host. The worker retries alias propagation up to five reads,
then fails without provisioning if the evidence still differs. The first staging build with this writer must land
before generated URLs qualify. A skipped web build on a mobile-only commit
does not produce an observation. Never count an older deployment as that commit.

Dispatch from `main` with a full SHA in protected `test` or `main` history to
verify a release candidate. For a prospective merge outside those histories,
a maintainer must review the exact candidate tree, publish its commit at the
protected `verification-candidate` tip, and dispatch that SHA from `main`.
Keep that ref at the candidate until admission. Follow the same process for
automated Changesets updates. When the head or base changes, verify the new
prospective tree. Candidates leave the staging streak unchanged.
Automatic observation admits the then-current `test` revision only. Distinct
stage deliveries for an already qualifying revision cannot increment the streak
again. Duplicate request IDs are recorded only once across runner restarts. A
failed or interrupted observation leaves a durable record in
`observations.sqlite`. An interruption without a verified receipt resets
qualification conservatively, and the independent sweep still retires the
resources. Keep the state directory and its SQLite database across runner replacement.

Start the trusted-harness rollout with a fresh observations ledger. Keep any
older observation reports for diagnosis outside the qualification history.
The workflow publishes only the structured JSON report and a GitHub job summary.
Private Playwright output is discarded when the coordinator exits. The runner's
temporary filesystem must be private and should be cleaned by the host following
an abrupt process termination. Keep screenshots, traces and video disabled in
authenticated tests. The report expires after seven days for a pass or 14 days
otherwise. The durable ledger retains the outcome and cleanup evidence.

The approved skip registry at `scripts/browser-verification/approved-skips.json`
starts empty. When a skip is approved, use its reported case `key` and provide
`reason`, numeric `issue`, ISO `reviewDate`, and `alternative` coverage where
feasible. The former WebKit email keyboard exception has no standing approval.
A skip added there without an approved, current exception resets qualification.
