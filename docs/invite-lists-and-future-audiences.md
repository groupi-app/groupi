# Invite Lists and Future Audiences

The [invite list specification](https://github.com/groupi-app/groupi/issues/254)
records the original October 2026 scope. The later Group decisions below
supersede early proposals about naming and access.

## Table of Contents

- [Confirmed Invite List Scope](#confirmed-invite-list-scope)
- [Group audiences and ownership](#group-audiences-and-ownership)
- [Proposed Red Room integration](#proposed-red-room-integration)
- [Behavioral checks](#behavioral-checks)

## Confirmed Invite List Scope

- The first implementation specification covers invite lists only.
- The first release includes web, the native mobile app, the developer API, and
  the CLI.
- An invite list is a private saved collection of existing Groupi users, owned by
  its creator. Lists are not shared with other users.
- Names are trimmed to 1–100 characters and unique per creator ignoring case.
  Limits are 100 lists per creator, 100 people per list, and 100 distinct
  recipients per send. Oversized sends must not be silently truncated.
- People manage invite lists on a dedicated Settings page. Editing a list
  sends no notifications and leaves membership unchanged.
- The existing event invitation flow offers "From list," showing the current
  user's lists with an add-more/create affordance. Inline creation uses another
  screen in the same flow; on web it remains inside the same dialog rather than
  opening a nested modal. Back restores the previous invite screen's selection,
  search, and navigation context. Settings retains full list management. Native
  currently presents invitations as a screen; its presentation must preserve the
  same domain rules and draft behavior.
- Selecting lists populates an editable recipient selection before an explicit
  send. Overlapping lists deduplicate people, and existing event members are
  skipped, as are pending invitations. Banned or otherwise ineligible recipients
  are skipped with privacy-safe explanations while the other selection remains
  usable. Blocks and private recipient settings must not be disclosed by those
  explanations. Use privacy-safe generic unavailability wording in all clients
  and API output rather than exposing which confidential condition applies.
- Using a list is functionally equivalent to adding its current people
  individually. It creates no intrinsic event-to-list link. Sent invitations use
  a snapshot; later list edits or deletion do not change them. Deletion removes
  the list from future picker choices without being blocked by prior event use.
- User selection follows the existing invite picker model, rather than a new
  friends-only restriction. Search visibility and send-time eligibility differ in
  the current code. Lists store people independently of event-specific
  eligibility, which is revalidated when inviting.
- A saved list requires a name and at least one user; empty lists are not allowed.
- The inline editor has Back/Cancel, Save, and Save and use actions. Save persists
  the list only, without changing the invite selection. Save and use persists the
  list and adds its current people to the editable invite selection without
  sending. Both save actions return to the previous invite screen; only Save and
  use changes its selection.
- Lists store people only. Role and optional message are chosen when inviting:
  Attendee by default and Moderator only for organizers. Preserve existing
  message validation; the separate proposal to align all inputs at 480 characters
  was not presented or approved.
- Every applicable dirty-editor close path, including X, Escape, outside press,
  and native Back, prompts before discarding. The invitation flow shows a
  confirmation screen in the same dialog/flow, not another modal. Keep Editing
  retains the editor draft; Discard restores the previous invite screen and its
  context.
- Saving, using, editing, or deleting a list does not itself send invitations,
  create event memberships, or change RSVP responses.
- The developer API supports private list creation, reading, updating, deletion,
  and a one-call operation to invite a list's current people to an event. The CLI
  supports the same feature. Repeated requests must not create duplicate
  invitations or notifications; implementation uses established authentication,
  permission and protected-retry conventions.
- If every person's account disappears, retain the named list marked Needs
  attention and prevent use until an existing person is added. Normal creation
  and saving still require at least one existing person. Deleted profile details
  are not retained as display data. Owner deletion removes owned private lists.

## Group audiences and ownership

An invite list supplies recipients at send time. Editing the list later cannot
change access. Group membership, by contrast, can affect ongoing eligibility.

- [Independent Events](./adr/0002-group-audiences-and-independent-admission.md)
  can reach multiple Group audiences. Discovery can explain which membership
  made an Event visible. It does not invite the person, join the Event or set an RSVP.
- [Group Events](./adr/0011-explicit-group-events.md) belong to one Group.
  Apply the Group's creation policy and external guest rules separately from
  invitation selection. An invite list cannot bypass those rules.

## Proposed Red Room integration

The desired Red Room experience is a new page on the Bound in Red Astro frontend,
with Red Room branding throughout. The explored flow includes phone OTP login, a
first-visit questionnaire application, a returning pending user's thank-you or
status screen, and events visible to accepted users by default with selected
audience exceptions. RSVP is intended for a later phase.

The proposal would use Groupi to avoid maintaining a second attendee database.
Before adopting it, confirm how the client authenticates, who owns questionnaire
data, how approval maps to Group membership, and which delegated permissions
the client needs. Follow [bounded credential authority](./adr/0006-bounded-credential-authority.md).
This proposal does not establish a deployed integration.

## Behavioral checks

- Exercise authenticated Convex and REST writes with unavailable recipients,
  changed permissions and retries. Check that skip explanations preserve privacy
  and that a retry cannot send duplicate notifications.
- Test web and native dismissal paths with unsaved changes. Verify focus
  restoration, announced screen changes and draft retention when switching views.
- Exercise CLI commands through HTTP, including oversized sends and retries.
