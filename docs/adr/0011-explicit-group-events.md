---
status: accepted
---

# Introduce explicit Group Events

Some communities need participation in their Events to depend on continuing
Group membership. A Group Event belongs to exactly one Group. The existing
Independent Event model in [ADR 0002](./0002-group-audiences-and-independent-admission.md)
continues to apply to existing Events and to new Independent Events. Independent
Events can still be shared with multiple Group audiences. The first release has
no conversion or reassociation path.

Group Event creation follows an owner-configured policy separate from
Independent Event sharing. The default is Managers Only. An owner can allow
all eligible Group members to create. The creator joins as an Organizer with
a Pending RSVP. Other members and managers join explicitly and RSVP separately.

Current Group owners and moderators derive Organizer authority without taking
a roster place. Only Group managers can offer or revoke named Organizer roles.
A named appointment requires acceptance from an existing Event participant who
is a current Group member. Appointments are additive and preserve RSVP.
Current Group managers must first lose or transfer their Group role before they
can be kicked or banned from a Group Event.

Required onboarding pauses an ordinary member's Event access and actions while
preserving their registration and RSVP. Departure or removal ends current
participation and access. Rejoining restores eligibility, and participation
requires a new Join. Completed history follows the existing retention rules.
Reopening preserves only registrations that remained eligible. Group deletion
requires resolving all active Group Events, including undated Events. A deleted
Group's completed Events retain attribution and cannot reopen.

An Event can enable external guests. A Group manager or named Organizer issues
a fresh invitation bound to the recipient's verified account. Unauthenticated
and wrong-account previews show neutral guidance. An intended recipient can
view essential logistics before accepting. Acceptance joins the Event with a
Pending RSVP. One guest invitation admits one person as an Attendee.
Disabling guests requires confirmation, closes pending external invitations,
and ends active participation that depended solely on guest access. Re-enabling
guests requires fresh invitations. A pending invitation expires at Event
completion or its optional earlier expiry. Link expiry after acceptance does
not end the resulting participation.

[Coordinated exclusion](./0010-coordinated-community-exclusion.md) and existing
bans override guest invitations. Current Group managers retain the protection
described above. [Bounded credential authority](./0006-bounded-credential-authority.md)
continues to require explicit scope and transactional authority. Derived
authority adds no delegated resource or action scope.

The accepted design and its test boundaries are recorded in
[#401](https://github.com/groupi-app/groupi/issues/401). This decision records
the intended contract. The spec tracks its implementation and validation.
