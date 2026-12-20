# Historical staging presence reconciliation

The December staging comparison for [Groupi #509](https://github.com/groupi-app/groupi/issues/509) found 20 new `personPresence` rows. The pre-run, post-run, and verified exports contained 34, 54, and 54 rows respectively. The 20 candidates are the exact document IDs in the post-run export that are absent from the pre-run export. The verified export and a subsequent read-only query against `zany-rooster-824` gave the same candidate classifications.

| Disposition                                             | Verified export | Live read-only check |
| ------------------------------------------------------- | --------------: | -------------------: |
| Attributable to an exact fixture person ID              |               1 |                    1 |
| Ambiguous, with no available fixture ownership evidence |              19 |                   19 |
| Already absent                                          |               0 |                    0 |
| **Total**                                               |          **20** |               **20** |

The matched fixture person appears in both a run-generated manifest and the historical cleanup inventory. The audit examined 12 run manifests. The remaining 19 candidates appear in neither those manifests nor the inventory. All 20 still referenced missing profiles at the live check. A missing profile and presence timestamps supply no ownership evidence. The staging repair has removed zero rows so far.

## Current disposition

The table records the earlier audit in #514. This work did not independently
verify the private source exports, 12 manifests, cleanup inventory, or current
staging state. The one previously attributable row remains pending a current
read-only assessment and separate owner approval before any removal. The 19
previously ambiguous rows are retained. Current absence and ownership are
unverified for all 20 candidates. No staging writes were attempted.

## Reproduce the offline audit

Run this against the private exports and manifests from an independently verified artifact directory. Supply run-generated manifests whose provenance and deployment have been checked. Use the same historical baseline and observed exports with a current,
authorized read-only snapshot. The script prints aggregate counts and a
disposition for each candidate, numbered in ascending historical document ID
order. It omits the underlying document and person IDs. The current export
must contain both presence and profile tables so an absent profile can be
distinguished from missing evidence.

```bash
node scripts/browser-verification/historical-presence.mjs \
  "$evidence"/{snapshot,after}.zip "$current_snapshot" \
  "$evidence"/*-output/*/evidence/*manifest*.json
```

## Apply the reviewed repair

These records predate the durable fixture ownership ledger. The regular fixture retirement operation uses identities recorded when an attempt creates resources. The one-time internal operation `e2e/historicalPresence:cleanupReviewedOrphan` accepts only the exact row and person pair approved in this audit. Its source stores the SHA-256 digest of the JSON array `[rowId, personId]`. The transaction checks the staging deployment, the approved digest, the current row owner, and profile absence. It can remove one matching presence row.

Following deployment of the reviewed code to staging and explicit approval to apply the repair, recover the pair from the private evidence. Use the staging Convex administrator interface to invoke the internal operation with `{ rowId, personId, apply: false }`. An `attributable` receipt permits an approved invocation with `apply: true`. A successful apply returns `removed`, and a repeat returns `alreadyAbsent`. Verify the historical candidates again with a read-only query. Keep evidence, mutation arguments, and private IDs out of public artifacts. Preserve the 19 ambiguous rows unless additional trusted artifacts establish ownership.
