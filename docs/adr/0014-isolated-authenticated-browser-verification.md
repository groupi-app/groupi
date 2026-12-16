# Isolated authenticated browser verification

Authenticated browser tests create and delete data, and persistent staging contains
accounts and content used for human QA. Each automated run will use a disposable
Convex deployment and Vercel preview built from the same revision, with synthetic
identities, temporary credentials, and test-only delivery adapters. We accept
extra provisioning time and cost to isolate concurrent runs, prevent external
deliveries, and verify cleanup before trusting a result for release.

See the [staging reliability plan](https://github.com/groupi-app/groupi/blob/37992d36eb2b5c33a745509d4abc25806af81b2f/docs/staging-reliability-plan.md) for rollout and acceptance.

The [proposed replacement](0015-local-browser-verification.md) records the
revised decision under #501. Keep this record for historical context.
