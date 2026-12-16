# Browser verification readiness

Use the [staging plan](staging-reliability-plan.md) to identify the current
phase and the [promotion runbook](browser-promotion.md) to evaluate admission.
Historical #514 results establish context. Begin qualification at zero once
combined verification works.

## Local authenticated jobs

- Check out the exact candidate with read-only access and no persisted
  credentials. Run independent jobs with fresh databases and one worker per
  browser. Record pinned dependencies, runtime, browser version and candidate.
- Verify localhost origins, client and action targets, callbacks, readiness,
  capture and run identity before writes. Generate short-lived credentials and
  seed synthetic identities per attempt. Prove identity and destination on
  primary login and fallback independently, including intercepting the actual
  sign-in email request.
- Verify no external traffic at runtime and exercise capture for email, push,
  Discord and webhooks through asynchronous deliveries. Check scope, recipients,
  payloads, permissions and duplicates. Use a 10-minute startup ceiling,
  45-minute job ceiling and 60-minute fixture and credential lifetime. Record
  timings, disk and resource use.
- Compare expected test cases against actual cases, attempts and exit status.
  Retain up to two diagnostic retries. Classify recovered tests as flaky.
  Repeat confirmed infrastructure failure once with fresh services and
  preserve both results. A browser exception requires owner approval, a
  tracking issue, scope, reason and expiration within 14 days. Isolation,
  authorization, delivery safety and cleanup always apply.
- Attempt scoped cleanup on partial setup and cancellation. Retire temporary
  credentials, stop services and dispose of storage. Validate independent
  sanitized receipts. Missing evidence requires a fresh run. Browser emulation
  and reviewed visual comparisons remain advisory until policy changes.

## Hosted staging pair

- Serialize trusted rollouts and deduplicate trusted events. Let an active
  migration reach a safe stopping point. Supersede queued revisions safely.
  Recheck current revision before publishing readiness. Pin frontend and backend
  SHAs, deployment identities, fingerprints and actual binding independently.
- Apply the [backend recovery policy](staging-backend-recovery.md) for release
  classification, recovery-point evidence and failure handling. Expand compatibly, verify
  older clients, release clients, migrate, then later retire old behavior.
  Verify the backend before changing the frontend. Keep prior compatible code.
- Check the immutable frontend and `test.groupi.gg` after bounded propagation.
  Restrict allowed origins and reject redirects, missing identity, production
  bindings and stale aliases. Use three read-only browsers for public queries,
  assets, HTTPS, WebSockets, navigation, auth UI and endpoint availability,
  critical script errors and safe configuration assertions. Verify safe auth
  origin and passkey metadata, expected delivery policy, disabled fixture
  authentication and disabled test capture. Hosted checks use no login
  submissions or fixture mutations.
- On uncertain binding, hold readiness and contain the affected alias. Preserve
  the last working frontend on build failure. Review migration failures before
  recovery, restore only compatible code and require separate data restoration
  authorization. Reverify the recovered pair. Monitor every six hours and
  group persistent incidents into a single issue. Scheduled checks never qualify.

Publish one authoritative GitHub summary with verified provenance, source,
browser inventory, retries, exceptions, hosted identities, staging health,
cleanup, incident and qualification evidence. Disable auth capture. Withhold
unsafe artifacts and fail safety validation. Review any post-auth failure
screenshots and restrict diagnostic traces. Exclude videos, raw network
payloads, secrets, session data and private manifests. Retain passing
diagnostics seven days and failing diagnostics fourteen days. Keep durable
qualification and owner authorization separately.
