# Hosted staging pair verification

The readiness check compares evidence collected independently for the Vercel deployment and the shared staging Convex deployment. By default, the check requires an exact commit and Git tree for both. A protected caller can supply an independent equivalence check after each deployed identity is matched to its intended component. Fingerprints come from committed source and lockfiles.

## Protected rollout caller (#524)

See [Coordinated staging rollout](staging-rollout.md) for the adapter and activation requirements.

1. Resolve the current protected `test` SHA and the reviewed staging project and deployment identifiers. Resolve Vercel preview identity through trusted provider metadata. An event origin or a public manifest by itself cannot supply that identity.
2. For a GitHub deployment-status trigger, call `stagingEvent` with the GitHub event, reviewed numeric repository and Vercel actor IDs, current SHA and selected preview metadata. An immutable generated URL is accepted when it matches the selected deployment. For an alias-only event, independently correlate the selected preview to the GitHub deployment ID and supply it as `aliasDeploymentId`. The callback `claim(key)` must atomically record the Vercel deployment key and return false on duplicates. Persist claims in the protected caller. Coordinate permitted retries using the existing claim.
3. Before any backend write, prepare the preview in a separate clean checkout without moving the alias. Match its provider project, immutable deployment URL, commit and tree to the approved inputs. Await `checkStagingWeb(web)` to verify the deployed manifest and both Convex origins. Stop on failure. The hostname filter rejects known `groupi-git-*` branch aliases. Only the provider can establish that a URL is immutable.
4. In a fresh clean backend checkout of the selected SHA, run `node scripts/staging-source.mjs <full SHA>` immediately before the authorized backend push. This writes a source stamp bundled with the backend HTTP action. The endpoint only emits an installed stamp at the reviewed staging backend. The stamp generator performs no network calls.
5. Await `checkStagingBackend(backend)` and repeat `checkStagingWeb(web)` before moving the alias. Confirm the prior alias destination with the provider. After routing, check both deployments with `checkStaging({ web, backend })` or `node scripts/staging-readiness.mjs <trusted-expected.json>`. The verifier retries stale alias manifests for up to four waits. A redirect, changed response URL or failed alias request stops verification. A custom compatibility decision must resolve to boolean `true`.
6. Serialize rollouts and recheck the current protected SHA and expected provider identities before publishing. Preserve already authorized candidate requests separately.

The expected web object contains `deploymentId`, `projectId`, `commit`, `fingerprint`, `deploymentHost`, `environment` (`preview`), `branch` (`test`), `convexUrl` and `convexSiteUrl`. The Convex object contains `deploymentId` (the Convex deployment name), `commit`, `fingerprint`, `environment` (`staging`) and `origin`. Build metadata uses the same exported Convex client and HTTP origins as the web build. Vercel must provide deployment and project IDs, Git metadata and the generated deployment hostname. [Vercel system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables)

## Hosted smoke consumer (#525)

Require a current `status: verified` pair result. Use its `alias` and `web.deploymentHost` for both browser targets. Confirm actual browser connections and the public auth configuration independently. The pair result includes only validated public identity fields and a timestamp. It gives no signed-in behavior, browser connectivity or delivery-policy evidence.

## Local evidence and pending acceptance

Run `node --test scripts/staging-readiness.test.mjs`. The fixture replay accepts an event with the generated Vercel origin and rejects unrelated previews, stale revisions, recursion and duplicate claims. HTTP fixtures exercise a matching pair, a healthy backend with stale code, stale aliases, production binding, redirects and missing evidence.

Live acceptance needs an authorized coordinated rollout with both stamps, confirmation that Vercel exposes the required system metadata and serves the immutable preview to the protected read-only verifier, and replay of real GitHub/Vercel events against the protected caller. Until then, the existing generic public readiness probe provides reachability only.
