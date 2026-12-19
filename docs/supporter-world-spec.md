# Groupi Supporter and World Specification

Specification synthesized from the agreed design. Product decisions and testing
boundaries are confirmed; published as
[GitHub issue #352](https://github.com/groupi-app/groupi/issues/352).

**Proposal.** The following stories and tests describe intended behavior.
They do not confer membership on people who use the existing
[one-time contribution link](./support-contributions-operations.md).

## Table of Contents

- [Problem Statement](#problem-statement)
- [Solution](#solution)
- [User Stories](#user-stories)
- [Implementation Decisions](#implementation-decisions)
- [Testing Decisions](#testing-decisions)
- [Out of Scope](#out-of-scope)
- [Further Notes](#further-notes)

## Problem Statement

People who want to support Groupi regularly should receive a small, meaningful
thank-you without making event planning feel paywalled. Existing themes and
planning features must remain available to everyone. A supporter membership needs
an identity of its own, distinct from the separate one-time contribution option.

## Solution

Offer Groupi Supporter for $3/month or $30/year in USD. Members may display a
profile badge and opt into Groupi World: a public, explorable 2D town square where
little characters inspired by Groupi's logo wander, wave, sit, and gather. Each
resident represents one participating supporter, who chooses its color and
accessories. Visitors can select residents to see minimal profile cards.

Launch on the web, including mobile browsers. Keep participation and recognition
optional, movement independent of real online status, and ordinary Groupi
features unchanged. Prototype the world while assets are sourced; enable live
membership purchases only when the promised experience is ready.

## User Stories

1. As a user, I want to support Groupi regularly, so that I can help sustain an
   app I enjoy.
2. As a potential supporter, I want a clear choice of $3/month or $30/year in USD,
   so that I understand the recurring commitment before paying.
3. As a user who does not subscribe, I want existing planning features and theme
   customization to remain free, so that I retain the app I already use.
4. As a visitor, I want a separate Groupi World footer link, so that I can find
   the scene without changing the one-time Support Groupi checkout destination.
5. As a signed-out visitor, I want to explore the world, so that I can discover
   the community before creating an account or subscribing.
6. As a world visitor, I want a quiet explanation of membership and a Become a
   supporter action, so that I can learn how to participate without pressure.
7. As a supporter, I want membership linked to my account, so that I can manage
   my own character and recognition.
8. As a supporter, I want to preview what becomes public before joining, so that
   my participation is informed and voluntary.
9. As a supporter, I want an explicit Join the world choice, so that paying does
   not automatically place my profile in a public directory.
10. As a private supporter, I want to remain out of the world, so that I can fund
    Groupi without public recognition.
11. As a supporter, I want one resident representing me, so that my presence is
    recognizable and does not crowd out other supporters.
12. As a supporter, I want to choose from a curated color palette, so that my
    resident has an appearance I like.
13. As a supporter, I want my selected color to look consistent across viewers'
    app themes, so that my character has a stable visual identity.
14. As a supporter, I want a head accessory and a carried accessory, so that I
    can personalize my resident.
15. As a supporter, I want the initial accessory catalog included in membership,
    so that customization does not require additional purchases.
16. As a supporter, I want a live customization preview, so that I can see my
    choices before saving them.
17. As a supporter, I want customization saved to my account, so that it is
    available when I return or use another device.
18. As a supporter, I want an optional profile badge, so that I can express my
    support outside the world.
19. As a supporter, I want resident and badge visibility controlled independently,
    so that I choose the kinds of recognition I receive.
20. As a visitor, I want a compact illustrated town square, so that the world
    feels coherent and inviting.
21. As a visitor, I want residents to wander, wave, sit, and gather autonomously,
    so that the square feels alive without requiring other users to be online.
22. As a supporter, I want character activity to be separate from my online
    status, so that the scene does not reveal my actual activity.
23. As a visitor, I want to explore the scene with a pointer or touch, so that
    the world works on desktop and mobile browsers.
24. As a visitor, I want to hover, tap, or focus a character to inspect it, so
    that resident discovery is not limited to one input method.
25. As a visitor, I want the profile card to show avatar, display name, and
    username, so that I can identify the resident's owner.
26. As a participating supporter, I want the public card to omit email, presence,
    and unrelated profile details, so that joining has a narrow privacy impact.
27. As a visitor, I want a rotating selection of residents, so that the square
    remains usable as the community grows.
28. As a visitor, I want to search a resident directory, so that I can find someone
    who is not currently shown in my scene.
29. As a visitor, I want selecting a directory entry to bring that resident into
    my local scene, so that search leads to a visible result.
30. As a participating supporter, I want Find me to reveal my character, so that
    I can easily locate it regardless of the current selection.
31. As a visitor to a small community, I want the scenery to remain inviting
    with few residents, so that a quiet square still feels intentional.
32. As a keyboard user, I want to browse the directory and profile cards and
    select characters, so that the experience is not pointer-only.
33. As a visitor who prefers less motion, I want reduced-motion support and a
    pause control, so that I can browse comfortably.
34. As a person who cannot use the visual scene, I want the directory to provide
    the same resident discovery and profile information, so that I can participate.
35. As a supporter, I want to hide my resident at any time without losing its
    customization, so that I can withdraw public participation independently of billing.
36. As a cancelling supporter, I want my perks through the paid period, so that
    cancellation does not remove time I already paid for.
37. As a former supporter, I want my resident removed when paid eligibility ends,
    without a public cancellation marker, so that my billing status stays private.
38. As a returning supporter, I want my saved customization preserved, so that
    I can return without recreating my character.
39. As a supporter whose renewal fails, I want eligibility to follow the paid
    period and recover after successful payment, so that access reflects payment.
40. As a returning supporter, I want my visibility choices respected, so that
    restored eligibility does not override a deliberate choice to stay hidden.
41. As a supporter receiving a full refund for the current period, I want its
    paid perks to end consistently, so that membership reflects the refunded payment.
42. As a user deleting my account, I want my resident and saved customization
    removed and future renewals stopped, so that deletion does not leave me visible
    or continue charging me.
43. As an operator, I want billing updates processed reliably, so that repeated
    or delayed notifications do not create duplicate membership or incorrect perks.
44. As an operator, I want refunds handled manually initially, so that I can
    resolve cases without building a separate refund-management product.
45. As a supporter, I want purchases opened only when the advertised experience
    works, so that I receive the membership I paid for.
46. As an operator, I want licensed, compatible scenery and accessory assets,
    so that the world can be distributed and maintained with the app.

## Implementation Decisions

- Use the glossary terms supporter membership, Groupi World, and resident. Keep
  this feature and its account-linked recurring billing separate from one-time
  support contributions, which grant no perks and have no Groupi account linkage.
- Price membership at $3/month or $30/year in USD. It includes an optional
  resident, customization, and an optional profile badge. No existing event-planning
  capability or app theme becomes a paid entitlement.
- Own the web experience, its hooks, and tests within a focused feature module.
  Routes compose its public interface; reusable character and profile presentation
  can remain in the atomic UI system. Keep platform-independent business behavior
  reusable through the shared package, without platform-specific imports.
- Keep authoritative membership, ownership, visibility, and saved customization
  in the Convex domain. Enforce identity and ownership in each write transaction;
  client UI visibility alone must not authorize editing or public participation.
  Native Convex entry points and external billing adapters delegate to domain-owned
  operations, consistent with the backend ownership decision.
- Use reactive Convex subscriptions for shared membership and resident data.
  Local rendering and movement are presentation state, not authoritative business
  data. Keep the web application client-only; no Next.js server actions or API routes.
- Extend persistence to represent account-linked membership and paid-period
  eligibility, one saved character per supporter, independent resident and badge
  visibility, and billing reconciliation. Final table names and transport names
  are implementation details; preserve the existing event-membership concept.
- Billing must derive eligibility from verified provider state, not a browser
  success redirect or client-supplied flag. Keep provider credentials server-side,
  handle duplicate/reordered notifications safely, and associate records with the
  verified Groupi account. These are implementation requirements for the agreed
  lifecycle, not a decision to adopt a particular Stripe wrapper or SDK component.
- Cancellation leaves perks active through the paid period. Failed renewals do
  not extend that period. Expiration removes paid perks and public residency while
  preserving customization. Successful payment restores eligibility without
  overriding saved visibility choices.
- Manual refunds are sufficient initially. A full refund of the current paid
  period ends its perks; historical or partial refunds must not be mistaken for
  a full refund of the current period.
- Account deletion removes the resident and saved customization and stops future
  subscription renewals. Coordinate provider cancellation and local deletion
  reliably; a provider failure must not silently leave a renewing subscription
  after the application claims deletion completed. Delayed billing notifications
  must not recreate a deleted resident.
- Public participation requires explicit opt-in after previewing the visible
  identity. Hiding removes the resident from the square, directory, and direct
  resident lookup. Badge visibility is an independent choice.
- Return only avatar, display name, and username as public profile fields, plus
  the minimal resident identifier and appearance needed to draw and select the
  character. Do not reuse a general profile response containing email, bio,
  pronouns, presence, social graphs, or billing metadata. A presentation-only
  profile card can be reused with this intentionally limited data.
- Draw a 2D illustrated town square from a slightly elevated view. Preserve the
  recognizable homepage/logo character style. Existing editable SVG characters
  are a starting point; adapt their theme-relative colors to stable resident colors.
- Start with a curated palette, one head accessory slot, and one carried accessory
  slot. Validate supported catalog choices and show a live preview. All catalog
  items are included in membership; custom uploads and per-item purchases are absent.
- Use autonomous wandering, waving, sitting, and gathering. Each visitor simulates
  movement locally; shared resident identity and appearance remain consistent.
  Scene activity conveys neither live presence nor communication between owners.
- Show a rotating subset in one compact square and provide a searchable resident
  directory plus Find me. Selection brings an eligible resident into the local
  scene. Determine the visible cap through measured performance; use bounded data
  access rather than loading an unbounded supporter population into each browser.
- Respect reduced-motion preferences and offer pause. Provide keyboard selection,
  usable focus behavior, touch interactions, and an accessible directory with
  equivalent profile information; animated scene exploration is optional.
- Add a separate Groupi World footer link and a quiet membership action on the
  world page. Preserve the one-time Support Groupi link's direct checkout behavior.
- Source assets alongside prototyping; final scenery and accessory catalog are
  implementation inputs. Confirm visual compatibility and licensing for the
  repository's distribution model before including assets in a release.
- Deliver in order: the independent contribution link, a world prototype using
  existing characters and placeholder scenery, then the working world and
  membership lifecycle. Enable live paid membership only when the advertised
  experience and billing behavior have been verified.

## Testing Decisions

- Test observable feature behavior at the highest practical boundaries. Prefer
  the composed web experience and public Convex domain entry points over tests of
  private helpers, sprite internals, exact motion coordinates, or database layout.
- Use the repository's existing web interaction and Convex integration harnesses.
  Treat external billing ingestion as the additional unavoidable trust boundary:
  provider notifications must be authenticated before they affect domain state.
- Follow the add-on feature-page tests, which exercise the composed page and its
  behavior while mocking network-facing hooks. For the backend, use existing
  Convex test helpers, identity scenarios, and security-boundary tests. Public
  add-on configuration redaction tests provide prior art for asserting a limited
  response at the actual transport boundary.
- At the web feature boundary, exercise joining and its disclosure preview,
  customization and persistence feedback, separate visibility controls, directory
  search, selection, Find me, profile cards, and membership availability states.
  Assert visible outcomes and accessible interactions rather than private state.
- At the Convex domain boundary, test authenticated ownership, unauthorized edits,
  paid eligibility, opt-in visibility, directory/direct-lookup filtering, limited
  public fields, persisted customization, and restoration without overriding consent.
- Drive lifecycle scenarios through billing ingestion and observe the resulting
  domain reads: successful payment, failed initial payment, renewal failure,
  cancellation before period end, expiration, return, current-period full refund,
  unrelated refunds, and account deletion. Include invalid signatures, duplicate
  delivery, reordered or delayed notifications, and retryable provider failures.
- Check expiration at the paid-period boundary without relying on a later visitor
  action or an eventual unrelated webhook. An already-open scene and directory
  must stop exposing a resident whose eligibility or consent has ended.
- Test account deletion against external cancellation failures and late billing
  notifications. Verify absence from all public resident surfaces, removal of
  saved customization, and no continuing renewal or recreated resident.
- Extend the existing account-deletion tests that cover identity cleanup,
  other-user isolation, and stale sessions. The Discord OAuth action tests provide
  prior art for exercising real domain behavior while replacing outbound service
  transport. Explicitly verify scheduled cleanup and retry completion rather than
  relying solely on a passing test-runner exit code.
- Use browser checks for touch exploration, focus behavior, narrow layouts,
  reduced motion, pause, and the nonvisual directory. Measure representative
  sparse and busy scenes on desktop and mobile browsers to choose the population
  cap; do not lock tests to random movement paths or an arbitrary frame count.
- Verify Stripe billing with test-mode transactions and lifecycle events before
  live launch. Automated tests must not create real charges or depend on production
  credentials. Do not attempt to retest Stripe's payment implementation.
- Run the repository's required checks and focused meaningful regression tests
  during implementation. This spec-only task does not claim code was implemented
  or application tests were executed.

## Out of Scope

- Gating existing planning features, existing themes, or accessibility options.
- Native mobile integration and a homepage world preview in the first release.
- Direct character control, multiplayer synchronization, chat, or a continuously
  running server-side simulation.
- A fully 3D world, individually owned houses, a game economy, or gameplay progression.
- User-uploaded accessories, per-item purchases, and a promised recurring stream
  of new cosmetic content.
- Publishing email, presence, extended profile fields, social graphs, billing
  status, public cancellation markers, or donor leaderboards through the world.
- Automatically enrolling paying members in public recognition.
- Priority support, paid influence over development, or early access to core features.
- Automatic self-service refunds or a custom refund-administration interface.
- Broad changes to the existing profile privacy model beyond the new resident
  boundary; any pre-existing profile-query exposure is a separate issue.
- Charging for memberships before the promised experience is ready.

## Further Notes

- Product decisions are confirmed. Exact asset selection, final catalog contents,
  renderer choice, visible population cap, and billing integration details remain
  engineering or launch inputs, not a request for another product interview.
- Existing character artwork already supports colors, waving, and a party hat.
  World navigation, movement, persistence, and editing are new work. Existing
  theme customization remains available without a supporter entitlement.
- The existing general profile query returns more data than this feature should
  expose; reuse presentation selectively and implement the limited public contract.
- Stripe's [subscription webhook guidance](https://docs.stripe.com/billing/subscriptions/webhooks)
  explains asynchronous membership changes. Its [webhook guidance](https://docs.stripe.com/webhooks)
  covers authenticity, duplicates, and ordering relevant to the ingestion boundary.
- Asset sourcing and live Stripe configuration must be completed before paid
  launch. They do not prevent prototyping and test-mode implementation.
- Product decisions and testing boundaries were confirmed in the design session.
