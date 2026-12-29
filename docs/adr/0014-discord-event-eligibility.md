# Verify Discord membership for Event admission

The Discord Event add-on keeps the ordinary Event URL so forwarding it grants
no access by itself. Each Event can connect to one Discord server. Organizers
can allow all members of that server or require any one of a set of roles.
New setups that show this choice enable Discord admission by default.
Existing configurations keep admission off until an organizer enables it.

## Table of Contents

- [Admission through the Event link](#admission-through-the-event-link)
- [Verification and recovery](#verification-and-recovery)
- [Publication and privacy](#publication-and-privacy)
- [Configuration changes](#configuration-changes)
- [Moderation and continued membership](#moderation-and-continued-membership)

## Admission through the Event link

Discord eligibility alone does not put an Event in the Groupi feed. When a
person opens the link, Groupi automatically checks their linked Discord accounts.
Any one account can qualify. People without access see a restricted screen
where they can link Discord. Show the server name and icon, keep required role
names private and omit any invitation to join the server.

Eligible people see an Event preview. Even for invitation-only Events, the
organizer can allow them to join directly (the default) or require them to
request approval. Direct invitations and other admission paths remain independent.
Opening the link never enrolls anyone. Joining or approval creates an Attendee with
a Pending RSVP and the Event appears in their account.

Web and mobile support the same setup, linking, verification, joining,
application review and recovery flows. Older clients can continue to use
existing features without implicitly enabling Discord admission.

## Verification and recovery

The qualifying account must have completed any required server membership
screening and satisfy the role rules itself. Groupi can briefly cache preview
checks. Verify directly with Discord at each join, application and approval
that relies on Discord eligibility.

If verification is unavailable, pause that action and offer a retry. Preserve
pending applications, accepted memberships and independent admission paths.
If the server removes the bot, suspend Discord admission, notify the organizer
and offer reconnection with the saved configuration.

## Publication and privacy

People who qualify through Discord can preview the title, cover image,
description, date, time and organizer. The Groupi preview withholds the exact
location, attendee list, discussions and add-on content until admission.
These limits apply only to the Discord preview. Independent invitations and
other authorized views retain their existing visibility.

Only Event managers see the admission source in application review and attendee
management. Show the relevant server or Group name where applicable. Omit
linked Discord identities and role lists from the source label.

Discord publication has its own audience. Limited details include the title,
date, time and Groupi link. Full details also include the description and
location. Default to limited details when roles or approval are required.
Preserve existing publication settings. Show organizers a live preview of
the announcement before publishing. When they choose full details, warn
that everyone in the server can see the description and location, even if
only certain members can join.

Organizers can share the Event link before choosing a date so admitted
attendees can vote. Groupi publishes the Discord Scheduled Event automatically
once the date is final. Include a clear link to join or request access in
Groupi. Marking an Event as Interested in Discord has no effect on Groupi
membership or RSVP.

Apply access changes in Groupi immediately, even if Discord still shows an
older announcement. Retry failed synchronization automatically, show sync
status in the add-on settings and notify the organizer when they need to
intervene. A failed update or deletion can leave private details visible.

## Configuration changes

Before saving a change that expands access, explain who will gain access
and require organizer confirmation.

Changing servers immediately ends eligibility through the old server. Clear
the role selection and require confirmation before opening admission through
the new server. If Discord deletes a selected role, keep any remaining valid
roles. If none remain, suspend Discord admission and notify the organizer.
An empty selection caused by deletion must never open access to everyone.

When the organizer disables the add-on or changes eligibility, close pending
applications that lose their only qualifying path and tell applicants why.
Preserve applications with another valid path and all accepted memberships.

## Moderation and continued membership

Event bans and [coordinated exclusions](./0010-coordinated-community-exclusion.md)
override Discord eligibility. Ordinary Event removal allows an eligible person
to return. A Discord ban prevents the banned account from qualifying in that
server. Discord moderators have no authority to revoke Event membership.

Leaving the server or losing a role after admission
preserves accepted Event membership so attendees retain their commitments.
This follows [independent Event participation](./0002-group-audiences-and-independent-admission.md).
The add-on works without a Group and never enrolls anyone in a Group or in
[Group-managed Discord access](./0012-group-owned-discord-access.md).
