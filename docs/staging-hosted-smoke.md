# Hosted staging smoke

The protected hosted caller supplies the independently pinned expected pair described in [Hosted staging pair verification](./staging-pair-verification.md). Include a `smoke` object with `passkeyRpId` set to `test.groupi.gg` and boolean `emailDelivery` and `discordDelivery` values from the reviewed staging settings. These booleans describe whether Resend and the Group Discord bot are configured. Keep the policy in protected caller configuration. Confirm the approved values with the owner before the first hosted run.

Before moving the alias, call `runImmutableStagingSmoke(expected, browserTypes, options)` from protected orchestration. It verifies the immutable deployment and Shared TEST backend before and after three browser cases. It checks the auth origin and passkey settings against `test.groupi.gg` without contacting the alias. Require a passing result before cutover.

After moving the alias, call `runStagingSmoke(expected, browserTypes, options)` for both targets. Both entry points accept the same trusted identity and smoke policy. For component reuse, pass the protected compatibility verifier as `options.compatible`. The default requires matching commits and fingerprints.

For an authorized post-cutover check with the repository's locked Playwright dependencies and Chromium, Firefox and WebKit installed, run the following command. The CLI requires an exact pair.

```bash
node packages/web/scripts/staging-smoke.mjs /absolute/path/to/trusted-expected.json
```

The runner verifies the pair and read-only runtime attestations before browsing, then rechecks both after the browser cases. Each case uses a fresh browser context. It checks the homepage, sign-in navigation and controls, static assets, the anonymous Better Auth session endpoint and a successful public Convex query over a browser WebSocket. Run without ambient browser credentials or debug recording. No screenshots, traces or request payloads are part of the report.

Each browser also opens `/report-bug` and waits for the heading, description field and send button. It never fills or submits the form. After identity and configuration checks pass, the runner separately sends credential-free JSON POSTs with the literal body `{}`. It rejects redirects and checks each route once per run.

| Destination                                                    | Required response                                    |
| -------------------------------------------------------------- | ---------------------------------------------------- |
| Verified Convex site `/bug-reports` and `/bug-reports/receipt` | HTTP 403 on both routes without proxy authentication |
| Each verified web target `/api/bug-reports/receipt`            | HTTP 400 with code `invalid-submission-id`           |

The empty object fails receipt validation before any lookup. The runner never calls the web submission proxy, supplies a real receipt ID or sends a report. These checks leave report delivery and screenshot processing unverified. The scheduled HTTP monitor remains GET-only.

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
