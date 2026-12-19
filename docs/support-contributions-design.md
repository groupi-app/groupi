# Support Contributions

The [one-time contribution specification](./support-contributions-spec.md)
covers the implemented footer link. Follow the [operator checklist](./support-contributions-operations.md)
to verify checkout configuration before activation.

## Settled decisions

- Use the domain term **support contribution**, defined in
  [the glossary](../GLOSSARY.md#language).
- Present an understated **Support Groupi** link in the footer.
- Link directly to a Stripe-hosted Payment Link checkout, with a short explanation
  that contributions help fund hosting and development.
- Let the contributor choose the amount in USD, with $5 suggested and a $1 minimum.
- Payments are one-time and grant no rewards or feature unlocks.
- Make the link available to all web visitors, including those who are signed out.
  Native mobile integration is outside this release.
- Keep payment records entirely in Stripe, without Groupi account linkage.
- Open checkout in a new tab and use Stripe's thank-you confirmation after payment.
- Configure the checkout URL per deployment and hide the link when it is absent.
  Development can use a test URL; production uses the live URL.
- Deliver this feature before the separate
  [supporter membership and world](./supporter-world-design.md).

Stripe documents configurable suggested and minimum amounts in its
[Payment Links guide](https://docs.stripe.com/payment-links/create). Its
[tips and donations requirements](https://support.stripe.com/questions/requirements-for-accepting-tips-or-donations)
distinguish support for services provided from charitable donations; the checkout
description must accurately describe support for Groupi.
