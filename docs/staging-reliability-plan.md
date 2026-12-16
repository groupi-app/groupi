# Staging reliability rollout

See [#501](https://github.com/groupi-app/groupi/issues/501) and
[the #514 inventory](staging-reconciliation.md). Status is implementation
and verification pending. Use the [readiness guide](browser-verification-readiness.md)
for evidence and the [promotion runbook](browser-promotion.md) for admission.

| Phase                                                 | Exit evidence                                                                                                                         | Recovery                                                                                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Inventory and product fixes                           | All original areas mapped and isolated product fixes reviewed against existing CI                                                     | Revert the affected change and preserve its regression evidence                                                                              |
| Local proof (#505, #508, #510, #511)                  | Five clean Chromium runs followed by three clean runs of all desktop projects, each on standard Linux                                 | Diagnose app, backend or infrastructure failure with independent receipts. Repeat in a fresh environment                                     |
| Full observational suite (#506, #516–#521)            | Complete expected inventory, independent browser jobs and retries, capture and cleanup proof                                          | Keep automation observational and identify the failed case, attempt and revision. Repeat an identified transient infrastructure failure once |
| Controlled staging (#522–#526)                        | Protected serialization, compatible backup/rollback evidence, exact hosted identity and smoke at both URLs                            | Stop on backend failure. Keep the last working frontend if a build fails. Hold uncertain migrations for reviewed recovery                    |
| Combined report and rehearsal (#512, #513, #527–#529) | Protected provenance and accepted/rejected rehearsals with release hooks disabled                                                     | Withhold promotion; investigate candidate inputs and permissions                                                                             |
| Activation and retirement (#530)                      | Ten consecutive qualifying staging revisions, explicit owner approval, enforcement verified, replacement proves all required behavior | Halt affected promotions and use approved restoration. Keep historical reference and retain provisioning pending proof                       |

## Ownership and sequencing

Treat issue numbers as owners until the corresponding replacement PR names a
maintainer. Use separate PRs targeting `test` for product fixes, Expo,
fixtures and journeys, ownership and capture, readiness and trigger fixes,
local verification, coordinated rollout and recovery, and release controls.
Integrate shared paths sequentially in the isolated initiative checkout.

- Product owners #502–#504 take editor, theme and username code. #507 owns
  native release config and release workflows. They can ship under existing
  checks while integrated hosted acceptance proceeds.
- #505 owns fixture login and target verification. #508 owns receipts,
  retirement and cascade boundaries. #511 owns delivery adapters and fail-closed
  capture. Coordinate shared edits to Convex auth, schema, generated types and
  fixture helpers before #510 and #516 wire the stack. #506 owns journey
  assertions and coordinates shared Playwright changes with #516.
- #522 owns revision metadata and Vercel build binding. #523 owns backup and
  compatibility policy. #524 owns rollout serialization and recovery. #525
  owns smoke and #526 owns scheduled reporting. Coordinate the deploy trigger
  and workflow edits with #512.
- #512 and #527 own report provenance and the shared evidence contract. #528
  owns rulesets and #513/#529 own prospective merge policy. Land report
  validation before activation. #509 is independent and does not gate local
  proof. #530 owns final retirement after all replacement proofs.

Keep live Discord, real email and push, signed native previews, physical device
and VoiceOver checks visible as separate evidence. Have the owner verify
existing quota headroom before any rollout. Target zero recurring incremental
cost. Any spend, protected configuration change or deployment requires explicit
authorization. Preserve failures and avoid manufacturing staging revisions.
