# Disposable browser previews

Use the worker on a trusted Linux host that can reach Convex, Vercel and GitHub.
Keep a single durable state directory across requests and runner restarts. The
worker uses Linux `flock` to serialize provider operations and SQLite WAL to
record ownership. Browser jobs receive only their temporary fixture credential
and the exact pair of origins. The provisioning host must never execute or pass
provider credentials to an arbitrary PR checkout.

## Setup

Use Node 24, Git, tar, Corepack and util-linux. Set
`GROUPI_VERIFICATION_CONFIG` to an absolute path to a private JSON file with the
following keys.

- `repository` points to a trusted Git mirror containing the requested commits.
- `stateDirectory` points to a persistent local filesystem directory owned by the worker.
- `projects.backend` is the numeric Convex project ID as a string.
- `projects.web`, `teamId`, and `webName` identify the Vercel project and team.
- `repositoryId` is the GitHub repository's numeric ID as a string.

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
