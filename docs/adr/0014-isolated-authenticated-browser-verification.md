# Isolated authenticated browser verification

Authenticated browser tests create and delete data, and persistent staging contains
accounts and content used for human QA. Each automated run will use a disposable
Convex deployment and Vercel preview built from the same revision, with synthetic
identities, temporary credentials, and test-only delivery adapters. We accept
extra provisioning time and cost to isolate concurrent runs, prevent external
deliveries, and verify cleanup before trusting a result for release.

See the [staging reliability plan](../staging-reliability-plan.md) for rollout and acceptance.
