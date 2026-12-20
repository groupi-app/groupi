# Groups journey review

## Agreed scope

The web design was approved for implementation after the journey review. The
Group settings and Discord setup changes below were requested during implementation.
The published [implementation spec and verification tracker](https://github.com/groupi-app/groupi/issues/468)
also includes the approved native mobile parity.

Start the web redesign with Group home (`/groups/[groupId]`). Review the Groups
directory (`/groups`) as the entry point and follow the handoffs into joining,
onboarding, and management. Agree which of those screens needs a redesign once
its role in the journey is clear.

Use the Events directory and Event detail as references for the equivalent Group
screens. Review the paths for visitors, invitees, applicants, members,
moderators, and owners. Preserve the existing boundaries between Group admission,
Group onboarding, and independent Event access and participation.

## Agreed priorities

- Returning members see a compact **Members** preview below the Group header,
  followed by upcoming shared events as the first full section. The Events
  section offers **Create event** to people with permission. The empty state
  explains that there are no upcoming shared events.
- Visitors, invitees, and applicants see one clear next step when they can act
  and a plain status when they are waiting. Members with incomplete required
  onboarding see **Finish onboarding**. Optional questionnaires remain
  available without interrupting the visit.
- Owners and moderators land on the same home as members. They
  have a consistent entry to Group settings and a direct shortcut when work
  needs their review.

## Agreed placement

- Group home uses the Event attendee list as the model for a compact **Members**
  preview with avatars and a **View all members** link. Reuse the presentation
  where practical with Group roster data, roles, and permissions. Keep the full
  roster and its management actions off the home page.
- Posts, polls, forms, and lists belong in the main feed on both Group and Event
  detail pages. This replaces the earlier proposal for a **Tools** destination
  and per-type links on Group home.
- A single header menu contains **Group settings**, **Copy group link**, and
  **Your membership** when available. **Leave group** is in **Your membership**
  with confirmation. **Review applications** stays visible for authorized
  reviewers when applications are waiting.
- A shared Event card opens the existing Event experience. The card shows the
  title, date or scheduling status, and location when available. Eligible users
  can choose **Stop sharing** in the card's action menu. Show a confirmation
  dialog titled **Stop sharing this event?**, with **Cancel** and **Stop sharing**
  actions. Proposed copy: “People who can access this event only through
  [Group name] will lose that access. The event, existing RSVPs, and access
  people have separately will stay in place.”
- The directory defaults to **Your groups**, with one **Create group** action.
  An **Invited** tab shows the pending invitation count when people can respond.
  Invitation links still lead directly to the relevant invitation.

## Group and Event feeds

Use the same feed pattern on both detail pages. The Group feed sits below shared
events. The Event feed follows its existing event details and participation
controls. Both already render interactive poll cards in a separate block before
ordinary posts. Use that existing interaction as the reference for incorporating
polls, forms, and lists alongside posts.

- Posts, polls, forms, and lists appear automatically when created and visible
  to the viewer. The feed orders unpinned cards newest first with one loading
  control and one **New** menu that reflects the viewer's creation permissions.
- Every feed card supports **Pin** and **Unpin** for authorized users. Extend
  existing post pinning to all four types. Keep existing pins, show the newest
  pin first, and show each card once. The proposed default is the current limit
  of three pins per Group or Event, shared across all card types.
- Keep routine participation close to the card, including inline voting. Open
  the full item for longer forms, larger lists, results, or settings as needed.
  Keep Group and Event permissions, existing item links, and private response
  and results rules intact. The joining questionnaire remains part of Group
  onboarding.

## In-flight event creation change

Use the standard Event creation flow for new Group events. Keep **Create event**
in the Group's Events section. Reuse the standard wizard at the existing
`/create/group/[groupId]` entry point and carry the Group audience through
submission.

## Group settings and Discord

- Follow the Event settings pattern on web. Desktop uses section navigation
  alongside the selected settings page. Mobile starts with a category list and
  uses a back link on section pages.
- Put **Content** in its own Group settings category. Show Forms, Lists, and
  Polls as sections on one page, with the existing permissions for changing
  policies and managing items. Members continue to use the Feed and individual
  item links to participate.
- Put Discord inside **Add-ons**. Preserve the legacy Discord settings URL and
  notification links by routing them to the Discord section inside Add-ons.
- Start Discord setup with **Link Discord** when the account is unlinked.
  Once it is linked, use the Event add-on's server picker pattern. Show a named
  channel selector only after a server is selected. Preserve existing saved
  connections and role adoption.

## Source reviewed

The initial review used the local `origin/main` reference at `e48327b0`. Group
home already places shared events above the content navigation and offers
event creation in that section to people with permission. Its remaining actions
and destinations are spread across the header, separate menus, content
navigation, the member roster, and an explicit leave action.

## Journey checks for final review

| Situation                                                     | Expected experience                                                                                                           |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Signed-out visitor follows a Group or invitation link         | Show the available group identity and sign-in action. Return to the same destination after sign-in.                           |
| Invitee also has a pending application                        | Lead with the actionable invitation. Keep the application status and any permitted application actions available.             |
| Visitor is eligible to apply                                  | Start with **Apply to join**. Open the existing application form from that action.                                            |
| Applicant is waiting                                          | Show **Application pending**. Keep permitted edit or withdraw actions with the application. Approval leads to the Group home. |
| No action is currently available                              | Explain the available status and give a route back when appropriate. Keep unavailable content private.                        |
| Member has required onboarding                                | Lead with **Finish onboarding**. Keep independent Event access and any existing limited management privileges intact.         |
| Member has optional or completed onboarding                   | Let them go directly to shared events. Keep the questionnaire reachable in **Your membership**.                               |
| Authorized reviewer has pending applications                  | Show **Review applications** and link to the existing admissions queue. Retain existing notification deep links.              |
| List or section is loading, empty, or temporarily unavailable | Keep the surrounding navigation stable. Show the relevant placeholder, empty message, or recovery action in place.            |

Proposed implementation order: establish the common feed behavior, apply it to
Group home first, then use it on Event detail and finish the directory and Group
handoffs. Reuse the existing application, questionnaire, settings, and Event
creation flows. Check the implementation in a browser at desktop and mobile
widths, including keyboard navigation and the confirmation dialog's focus and
cancel behavior.
