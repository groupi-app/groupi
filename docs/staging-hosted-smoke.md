# Hosted staging smoke

The protected hosted caller supplies the independently pinned expected pair described in [Hosted staging pair verification](./staging-pair-verification.md). Include a `smoke` object with `passkeyRpId` set to `test.groupi.gg` and boolean `emailDelivery` and `discordDelivery` values from the reviewed staging settings. These booleans describe whether Resend and the Group Discord bot are configured. Keep the policy in protected caller configuration. Confirm the approved values with the owner before the first hosted run.

With the repository's locked Playwright dependencies and Chromium, Firefox and WebKit installed, run:

```bash
node packages/web/scripts/staging-smoke.mjs /absolute/path/to/trusted-expected.json
```

Protected orchestration can also import `runStagingSmoke(expected, browserTypes, options)`. When reusing a component, the caller supplies its protected compatibility verifier as `options.compatible`. The CLI requires an exact pair.

The runner verifies the pair and read-only runtime attestations before browsing, then rechecks both after the browser cases. Each case uses a fresh browser context. It checks the homepage, sign-in navigation and controls, static assets, the anonymous Better Auth session endpoint and a successful public Convex query over a browser WebSocket. Run without ambient browser credentials or debug recording. No screenshots, traces or request payloads are part of the report.

The browser forwards only allowlisted same-origin GET and HEAD requests for the page routes, assets and anonymous Better Auth endpoints. It rejects redirects and strips response cookies. It fulfills same-origin, non-navigation POST requests to the exact `/monitoring` path inside Playwright with HTTP 204 and reports the count as `containedTelemetry` for each browser and target. These requests never reach Vercel or Sentry, so the smoke run gives no evidence of telemetry delivery. Other browser writes are blocked, and attempted writes to the frontend or a Convex origin fail the case.

Convex WebSocket traffic is restricted to the reviewed staging backend's sync endpoint. The browser permits connection setup, anonymous authentication and query subscription changes. Query additions must have one empty object argument, no component path and one of these exact function paths.

- `auth/queries:getCurrentUser`
- `notifications/queries:getUnreadNotificationCount`
- `friends/queries:getPendingRequests`

The explicit WebSocket probe checks that the current-user query returns null. The two other queries are allowed to support anonymous page rendering. Credential-bearing authentication and mutation frames are blocked and fail the case.

Playwright blocks service workers, and the harness removes the service-worker API from the page so the app uses its unsupported-browser behavior. Service-worker registration, caching and offline behavior require separate verification. The runner still checks for JavaScript errors.

The backend staging identity endpoint emits only allowlisted configuration evidence, including staging passkey compatibility, fixture and capture settings, provider configuration and required auth configuration. The existing fixture login route attests its runtime switch through a staging-only GET. Signed-in hosted behavior, passkey ceremonies and provider delivery behavior remain unverified.

The CLI exits nonzero on any failure and emits a versioned JSON report with six browser and target results on a complete run. It reports bounded failure codes. Treat ambiguous connectivity errors as failed checks until trusted rollout or monitoring orchestration classifies them. A scheduled pass does not advance qualification.

Run the offline regression tests with `node --test packages/web/scripts/staging-smoke.test.mjs scripts/staging-readiness.test.mjs`. A hosted rehearsal still needs an authorized rollout containing both attestations and a credential-free immutable deployment URL.
