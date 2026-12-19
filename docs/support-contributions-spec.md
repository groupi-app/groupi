# One-Time Support Contributions Specification

Specification synthesized from the agreed design. Product decisions and testing
boundaries are confirmed; published as
[GitHub issue #351](https://github.com/groupi-app/groupi/issues/351).

The web footer implementation is in place. See [operations](./support-contributions-operations.md)
for configuration and activation checks. This specification does not establish
that a live checkout has been configured.

## Table of Contents

- [Problem Statement](#problem-statement)
- [Solution](#solution)
- [User Stories](#user-stories)
- [Implementation Decisions](#implementation-decisions)
- [Testing Decisions](#testing-decisions)
- [Out of Scope](#out-of-scope)
- [Further Notes](#further-notes)

## Problem Statement

People who enjoy Groupi have no unobtrusive way to help fund its hosting and
development. They should be able to contribute once, at an amount they choose,
without creating an account, subscribing, or purchasing access to app features.

## Solution

Add an understated Support Groupi text link to the existing web footer. It opens
a Stripe-hosted checkout in a new tab, where the visitor chooses a one-time amount
in USD, with $5 suggested and a $1 minimum. Stripe explains what the payment
supports and shows the thank-you confirmation. Groupi does not store a payment
record or connect this payment to a Groupi account.

This feature ships independently before the separate supporter membership and
Groupi World. It grants no rewards, recognition, membership, or feature unlocks.

## User Stories

1. As a visitor, I want a quiet Support Groupi link in the footer, so that I can
   choose to contribute without encountering promotional interruptions.
2. As a signed-out visitor, I want to contribute without signing in, so that
   supporting Groupi does not require an account.
3. As a signed-in user, I want the same footer link available, so that I can find
   the contribution option while using the app.
4. As a contributor, I want checkout to explain that support funds hosting and
   development, so that I understand what my payment supports.
5. As a contributor, I want to choose the amount, so that I can give what suits me.
6. As a contributor, I want $5 suggested, so that I have a helpful starting point.
7. As a contributor, I want the $1 minimum and USD currency made clear, so that
   I understand the amount I am authorizing.
8. As a contributor, I want an explicitly one-time payment, so that I do not
   accidentally start a recurring subscription.
9. As a contributor, I want secure Stripe-hosted checkout, so that Groupi does not
   collect or handle my payment-card details.
10. As a user with work open in Groupi, I want checkout in another tab, so that my
    current page and unsaved work remain available.
11. As a contributor, I want a thank-you confirmation after payment, so that I
    know the checkout completed.
12. As a contributor, I want my payment to stay separate from my Groupi account,
    so that contributing does not create a public supporter identity.
13. As a person who does not contribute, I want my app features to stay available,
    so that optional support does not affect my ability to use Groupi.
14. As a mobile-browser visitor, I want the footer to remain readable and usable,
    so that the extra link does not crowd or overflow the layout.
15. As a keyboard user, I want to reach and activate the support link normally,
    so that I can contribute without a pointing device.
16. As a deployment operator, I want to configure the payment URL, so that test,
    production, and self-hosted installations use the appropriate destination.
17. As a visitor to an unconfigured installation, I want the support link hidden,
    so that I am not sent to a missing or unintended payment destination.
18. As an operator, I want to review contribution records in Stripe, so that this
    simple support option does not require a second payment ledger in Groupi.

## Implementation Decisions

- Use the glossary term support contribution. The UI label is Support Groupi.
  Describe the actual purpose as supporting Groupi's operation and development;
  do not describe this as a charitable donation or promise tax deductibility.
- Extend the existing global web footer and public site configuration. The footer
  is already shared by public and authenticated routes. Preserve its understated
  text-link styling and make the added link fit narrow viewports.
- Make the Stripe Payment Link URL configurable per deployment. An absent URL
  hides the link. Do not add a fallback that sends an unconfigured installation
  to somebody else's payment account.
- Open the external checkout in a new tab using the existing safe external-link
  convention. No Groupi sign-in requirement or account identifier is appended.
- Configure Stripe's customer-chosen amount in USD with a $5 suggested amount and
  $1 minimum. Checkout copy identifies hosting and development as the purpose;
  Stripe owns the payment confirmation.
- This feature adds no payment tables, webhook receiver, account entitlements,
  or payment secrets to the browser. Stripe is the sole contribution record store.
- Keep the later Groupi World navigation separate. Support Groupi continues to
  open the one-time checkout rather than being repurposed into membership sales.
- Verify the destination in test mode before configuring production with a live
  Payment Link. No live charge is required for automated verification.

## Testing Decisions

- Test the highest useful boundary: the rendered footer as a visitor uses it,
  followed by a Stripe test-mode checkout walkthrough. Do not test private
  component structure, CSS class strings, or Stripe's internal implementation.
- Verify public and signed-in availability, configured destination, new-tab
  behavior, keyboard activation, and absence when unconfigured. Reuse the web
  component-testing conventions; avoid a new payment-specific test framework.
- Existing footer-copyright tests cover only copyright text. Use the rendered
  footer navigation as the behavior boundary rather than assuming those tests
  already verify link availability or external navigation.
- Check the actual footer at desktop and narrow mobile widths for wrapping,
  overflow, readable links, and visible focus. These are browser checks rather
  than assertions about exact spacing or snapshots of markup.
- Verify the Stripe test-mode configuration presents USD, $5 suggested, the $1
  minimum, a one-time payment, and the expected thank-you confirmation. Confirm
  that returning to the original tab preserves the Groupi page.
- There is no new backend behavior to test in this feature. Do not add an unused
  payment service or database seam merely to support tests.
- Run the required repository validation during implementation; this spec-only
  task does not claim application tests have been run.

## Out of Scope

- Recurring memberships, badges, residents, or any other paid perks.
- Groupi payment history, attribution to accounts, webhooks, or a custom checkout.
- A separate contribution explanation page or custom payment-success route.
- Native mobile UI, promotional banners, reminders to contribute, or feature gates.
- Replacing the agreed contribution flow with the later membership flow.

## Further Notes

- Deliver this independently before developing and launching the supporter world.
- A correctly configured live Stripe Payment Link is an operational launch input;
  it is not required to implement and verify the configurable footer behavior.
- Stripe's [Payment Links documentation](https://docs.stripe.com/payment-links/create)
  describes customer-chosen pricing, suggested amounts, and minimums. The
  [tips and donations requirements](https://support.stripe.com/questions/requirements-for-accepting-tips-or-donations)
  explain the distinction relevant to checkout wording.
- Product decisions and testing boundaries were confirmed in the design session.
