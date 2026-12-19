# CLI Pagination Design

The CLI readers adopted shared pagination in [#287](https://github.com/groupi-app/groupi/issues/287).
This record describes the October 2026 migration at commit `9655424f`.
The contract comparison and verification results refer to that migration.

## Table of Contents

- [Settled Decisions](#settled-decisions)
- [Contracts Before Migration](#contracts-before-migration)
- [Implementation](#implementation)
- [Verification](#verification)

## Settled Decisions

- Migrate all eight resource readers together: events, invites, notifications,
  social, attendance, event management, add-ons, and Discord.
- Standardize malformed-response rejection as part of the migration rather than
  preserving each reader's inconsistent handling.
- Preserve valid responses, command flags, and output formats.
- Reject a continuation cursor that repeats the supplied starting cursor or any
  cursor already encountered during retrieval. Apply this check before returning
  a bounded one-page result as well as when continuing full traversal.
- Reject any response page containing more items than the requested page size.
- Keep `--all` uncapped across total pages, items, and elapsed time. Retain existing
  per-request timeouts, retries, and traversal cycle detection.
- The shared module owns traversal, page-envelope validation, cursor tracking,
  page-size enforcement, and accumulation. Each reader supplies page fetching and
  item validation/projection. Request construction and capability checks stay
  local to the resource reader.
- Preserve existing supplied-cursor validation. Do not extend notifications'
  nonempty/8192-character input rule to other readers without a shared contract.
- Continue using REST v2, as required by
  [ADR 0001](./adr/0001-cli-rest-transport.md).

## Contracts Before Migration

All readers default to one page; CLI page size defaults to 20 and accepts 1 through 100. Explicit `--all` follows continuation from the supplied cursor, including
through empty pages, and currently has no aggregate page, item, or time limit.
Commands emit their success document only after retrieval completes. Transport
already owns per-request retries, timeouts, and redirect rejection.

Resource differences must remain explicit: events retain unknown response fields;
other readers project resource-specific fields. Notifications and Discord perform
capability preflights. Discord omits the `pagination=cursor` request parameter.
Invitation, notification, and attendance filters must survive every page request.
Add-on lookup also uses full traversal internally.

Evidence comes from `packages/cli/src/`, its executable tests, and the pagination
contract in `packages/cli/README.md`. An isolated reproduction confirmed that a
repeated starting cursor currently succeeds in events and fails immediately in
social on the pre-implementation baseline.

## Implementation

Add `packages/cli/src/pagination.js` with one exported asynchronous operation:

```javascript
readPaginated({ limit, cursor, all, fetchPage, projectItem });
```

`fetchPage({ cursor, limit })` returns the untrusted page response. Each reader
constructs its existing request and calls `readApi`, preserving resource paths,
filters, transport behavior, and query-parameter differences. Capability checks
remain in the reader before traversal begins.

`projectItem(item)` validates an untrusted item and returns its existing output
representation, throwing the reader's existing domain error on invalid data.
Events continue to retain unknown item fields; projected readers continue to
return their existing selected fields.

The helper returns a promise of `{ items, nextCursor }`. It does not write output
or yield partial results. Its implementation:

1. Tracks the supplied starting cursor and every subsequent continuation cursor.
2. Fetches a page through the reader's callback.
3. Validates that `items` is an array and `nextCursor` is null or a nonempty string.
4. Rejects an oversized page or repeated continuation before returning any result.
5. Validates/projects every item, preserving order and existing duplicate-item
   behavior. Cursor detection does not imply item deduplication.
6. Returns after one page unless `all` is set. Full traversal continues through
   empty pages and returns accumulated items with `nextCursor: null` at completion.

Pagination failures use `CliError` with code `INVALID_RESPONSE` and exit status 5.
Use consistent pagination-specific messages for malformed envelopes, oversized
pages, and cursor repetition. Preserve domain-item errors and propagate existing
transport errors. A later fetch or validation failure rejects the whole operation;
the executable emits no partial success document.

Use the CLI's existing ESM JavaScript and checked JSDoc conventions, with `unknown`
for untrusted responses and inferred projected item types. Keep authentication,
transport retries, command registration, and backend code outside this change.

Update the pagination documentation to describe rejection rules. No new flags or
changes to page-size defaults are proposed.

## Verification

Test the shared helper through the same interface used by readers, using local
fetch callbacks and representative item validation. Cover bounded and full reads,
starting-cursor repetition, longer cycles, oversized pages, empty continuing pages,
malformed first and later pages, item-validation failures, and transport failures.
Assert ordered results, preserved continuation, correct errors, and request counts.

Retain executable tests against local HTTP servers for all eight readers. Ensure
each migrated reader exercises continuation and its resource-specific filters,
projection, or preflight behavior. Keep command-level checks for exit status 5 and
empty stdout on failure; add missing add-on traversal coverage and regressions for
the newly standardized rejection rules. Exhaustive traversal combinations belong
at the helper interface rather than being repeated across every command family.

Run `pnpm --filter @groupi/cli test:run`,
`pnpm --filter @groupi/cli docs:check`, and `pnpm check`. These verify behavior,
generated-reference consistency, lint, types, and formatting. Broader checks are
required if implementation changes extend beyond this scope or before a later
commit/PR workflow as required by repository rules.

Recorded migration results: all 235 CLI tests, generated-reference
checks, and repository `pnpm check` passed. Web, mobile, and shared suites passed
through the existing Turbo cache. Convex's no-codegen suite passed all 641 tests
but reported six scheduler errors also reproduced on the unchanged baseline; the
full test command could not run code generation without a deployment setting.
Two independent reviews approved with no actionable findings.
