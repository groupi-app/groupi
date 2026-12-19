# Supporter World

Proposal for [Groupi Supporter and World](./supporter-world-spec.md).
Paid membership would be separate from [one-time support contributions](./support-contributions-design.md).
Asset selection and technical validation remain open.

## Agreed direction

- Offer Groupi Supporter for $3/month or $30/year in USD, including an optional
  resident, character customization, and an optional profile badge. Existing
  event-planning features and app themes remain free.
- Launch on the web, including mobile browsers with touch exploration. Native
  mobile integration is deferred.
- Provide a dedicated Groupi World page that everyone can explore. A small homepage
  preview can follow later.
- Add a separate Groupi World footer link. The world page explains membership with
  a quiet Become a supporter action; Support Groupi continues to open the one-time
  checkout directly.
- Represent participating supporters with little characters inspired by Groupi's
  homepage and logo, in a 2D illustrated town square with a slightly elevated view.
  Source scenery with rounded shapes, simple shading, and consistent perspective.
- Visitors can hover or tap a character to see a minimal profile card containing
  avatar, display name, and username. Preview these public fields before joining.
- Let supporters customize their character's color and accessories. Chosen colors
  remain consistent across viewers' app themes.
- Start with a curated color palette, one head accessory slot, and one carried
  accessory slot, with a live preview. All catalog items are included in membership;
  uploads and individually purchased accessories are outside the first release.
- Use one compact square with a rotating selection of residents. A searchable
  directory and Find me control bring a chosen resident into the visitor's local
  scene. Determine the visible population limit through performance testing.
- Make the directory and profile cards keyboard-accessible. Support keyboard
  selection of characters, a pause control, and reduced-motion preferences.
- Characters behave autonomously, with activities such as wandering, waving,
  sitting, and gathering. Their activity is independent of the owner's online status.
- Appearing in the world is optional, through an explicit Join the world choice.
- Supporters can hide their resident and badge independently at any time while
  retaining saved customization.
- Simulate movement independently for each visitor. Resident membership and
  customization are shared data; movement is not shared live state.
- Cancelled memberships retain their residents through the paid period. When that
  period ends, remove the resident from the public scene and preserve customization
  for a future return. Do not expose a public lapse or cancellation indicator.
- Failed renewals remove paid perks once the paid period expires. Successful payment
  restores eligibility while respecting the member's public visibility choices.
- Handle refunds manually initially. A full refund of the current paid period ends
  that period's perks.
- Account deletion removes the resident and saved customization and stops future
  subscription renewals.
- The user is willing to source assets. Asset sourcing can supplement existing
  artwork; no asset pack has been chosen.

The existing LogoSticker is editable SVG with color variants, a waving arm, and a
party hat. It is a potential starting point for characters, but lacks world movement
and a character editor. Its current theme-relative colors will need adaptation to
preserve residents' chosen colors across viewers.

## Proposed implementation sequence

1. Keep the existing one-time contribution link independent.
2. Build a small world prototype using existing characters and placeholder scenery
   while the user sources assets. Validate the perspective, character behavior,
   touch navigation, reduced motion, and keyboard/directory alternatives.
3. Select compatible scenery and the initial accessory catalog. Confirm the assets
   permit the intended distribution, including this repository's distribution model.
4. Implement account-linked membership billing and authoritative paid-period state,
   resident consent and customization, and the limited public resident directory.
   Validate payment notifications, cancellation, failed renewal, refunds, and account
   deletion before enabling live purchases.
5. Determine the visible population limit through performance testing on desktop and
   mobile browsers. Verify directory selection and Find me bring the selected
   resident into the local scene without exposing hidden or ineligible residents.
6. Open paid memberships only when the promised world and customization experience
   is ready. Native mobile integration and the homepage preview can follow later.

The public resident card needs a narrow set of fields and an explicit visibility
policy. Do not include private profile fields such as email or online presence.
