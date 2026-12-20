# Local authenticated browser verification and hosted staging checks

**Status** Proposed under [#501](https://github.com/groupi-app/groupi/issues/501).
Supersedes [ADR 0014](0014-isolated-authenticated-browser-verification.md) when
accepted. Operational activation requires separate owner approval.

Each Chromium, Firefox and WebKit job builds production-optimized web from the
candidate and runs a fresh pinned local Convex deployment with real schema,
components, Node actions and Better Auth. Each browser gets its own database and
job-only secrets. Setup may download pinned dependencies. Before provisioning
writes, verify local web, Convex client and action origins, callbacks, seeder
destination and capture mode. During execution allow only required local
traffic including WebSockets. Reject redirects and unexpected outbound attempts.
Capture all four delivery channels locally, including scheduled jobs and retries.

Candidate code, dependency installation and test code run without cloud or
persistent staging credentials, reusable checkout credentials or privileged
workflow permissions. Restrict the local admin key to provisioning. Protected
workflows independently validate identity, inventory, receipts and provenance
before writing readiness, issue or promotion records. Runner destruction bounds
interruption impact. Missing cleanup proof disqualifies a run even when the
runner has gone away.

Keep the existing Vercel and Convex staging projects and ordinary developer
previews. A protected rollout verifies the backend and frontend independently,
then read-only checks exercise both the immutable Vercel deployment and staging
alias. Those checks can verify public rendering, configuration and transport.
They cannot demonstrate signed-in hosted behavior, Vercel runtime auth behavior
end to end, Convex Cloud parity under load, or real notification delivery. A
healthy backend endpoint also cannot independently attest its source revision.

Reconsider narrowly scoped hosted isolation if the local runtime cannot support
required production APIs, or if repeated hosted-only regressions cannot be
distinguished by public checks or approved manual acceptance. Try compatible
pinned runtimes and the official container first. Evaluate existing quota,
credential scope, verified egress controls and teardown evidence before
proposing infrastructure. Obtain separate authorization for new resources or
spend.

See the [staging plan](../staging-reliability-plan.md),
[readiness guide](../browser-verification-readiness.md) and
[promotion runbook](../browser-promotion.md).
