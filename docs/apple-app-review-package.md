# Apple App Review information package

Draft for **Groupi: Plan & Share Events**, App Store version **1.0**, iOS build
**0.4.1 (7)**, submission `948ce9b8-54ed-4f92-b52f-abc55099cda1`.
Scope comes from the October 31 Guideline 2.1 Information Needed message
recorded in [issue #459](https://github.com/groupi-app/groupi/issues/459).
Source inspection at `7ebc47fc` describes current repository capabilities.
Release evidence for the submitted binary, its delivered update and backend
remains pending.

## Table of contents

- [Response draft](#response-draft)
- [Review Information Notes draft](#review-information-notes-draft)
- [Evidence checklist](#evidence-checklist)
- [Physical-device recording storyboard](#physical-device-recording-storyboard)
- [Source-supported service inventory](#source-supported-service-inventory)
- [Source verification](#source-verification)

## Response draft

Thank you for reviewing Groupi. Below are the requested video, app overview,
review access instructions, external services and availability information
for build 0.4.1 (7).

[Paste the completed Review Information Notes below into the response.
Attach the recording or provide the verified review-accessible URL. Resolve
every bracketed field and remove these drafting instructions before use.]

## Review Information Notes draft

1. **Physical-device video.** [Recording attachment or accessible URL.]
   Recorded on [iPhone model] running [iOS version] with build 0.4.1 (7).
   [Summarize the observed flow and give timestamps for registration,
   sign-in, event planning, reporting, blocking, deletion and any paid
   content shown.]
2. **Purpose and audience.** Groupi helps friends, community organizers and
   their guests plan gatherings together. Organizers can invite guests,
   collect availability through date polls and track RSVPs. Participants can
   find event details, updates and replies together as plans change.
3. **Review access.** [Verify these steps with the submitted build before
   using this copy.] Open Groupi, enter the demo email from the private
   review credentials and tap **Continue with email**. In a browser, open
   [the private reviewer code inbox](https://trustworthy-warthog-524.convex.site/app-review/inbox)
   and enter the access key from the private password field. Tap **View
   current sign-in code** and return to Groupi to enter the six-digit code.
   If the screen presents **Verify code**, tap it. Codes expire after
   15 minutes and can be used once. To get a fresh code, use **Resend code**
   in Groupi and retrieve the new code from the inbox. The private
   password field holds the key for the code inbox.
   From the Events list, open **Demo: Plan a game night** to see a date
   poll or **Demo: Weekend picnic** to see the scheduled Event and its
   discussion. [Verify these sample names and paths against the hosted
   reviewer account. Confirm how to reach the poll, RSVP and discussion
   for each relevant role. Include any
   additional account-type instructions and separately authorized private
   access here by reference to the private credential fields. Include paid
   feature access or the confirmed absence of paid content.]
4. **External services.** [Confirm the submitted configuration using
   the inventory below.] Groupi uses Convex for app data and to host
   its Better Auth sign-in. Resend delivers ordinary sign-in, invitation
   and notification emails. iOS push notifications are sent through
   Expo Push Service and APNs. [List any verified optional providers
   or integrations exposed by this build.]
5. **Regional behavior.** [Insert the confirmed availability across the
   selected storefronts and explain any region-dependent features or
   restrictions. If consistent, state that after verification.]
6. **Authority documentation.** [After owner confirmation, state that no
   regulated service or protected material requiring authorization applies,
   or identify what applies and reference the corresponding documentation.]

## Evidence checklist

| Request                  | Evidence required before use                                                                                                                                                                                                                                                                                                                        | Status                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 1. Physical-device video | Match the submitted binary, delivered update and backend. Record from launch on a physical iPhone running the latest supported iOS. Include registration, sign-in, deletion, reporting, blocking and any enabled paid content. Record timestamp index and verify playback access.                                                                   | Pending device capture and dated paid-content confirmation                         |
| 2. Purpose and audience  | Compare the draft with event, invite and discussion screens in the shipped build.                                                                                                                                                                                                                                                                   | Draft supported by source                                                          |
| 3. Access and setup      | Verify initial code, resend, consumed-code rejection, expiry and usable sample content on the hosted reviewer path. Confirm the inbox remains active through review. Confirm which account types and event roles are needed, each reachable path and any purchase setup. Supply usable credentials privately and confirm the review contact fields. | Source and runbook available. Hosted/device acceptance and private handoff pending |
| 4. Services              | Confirm the build/update manifest, deployed backend and enabled providers against the inventory. Include active optional integrations if relevant to the reviewer.                                                                                                                                                                                  | Source inventory below. Runtime confirmation pending                               |
| 5. Regions               | Owner confirms storefront selection and any features, content or purchase access that differ by region.                                                                                                                                                                                                                                             | Pending                                                                            |
| 6. Authority             | Owner confirms applicability of regulated services and protected material and supplies actual authorization when applicable.                                                                                                                                                                                                                        | Pending                                                                            |

Use [the reviewer access runbook](./app-review-access.md) for the existing
passwordless setup and the [sample event provisioner](../convex/appReview/mutations.ts)
for the expected fixtures. An Organizer, Moderator and Attendee are Event roles for
normal Groupi accounts. Confirm which roles need sample coverage and furnish
the exact routes, identifiers and any additional private access accordingly.
A platform administrator is a separate privilege. Keep the review account
non-admin and preserve it for reviewer use. Keep the access key, OTPs and
private identifying details out of the response, Notes, recording and repo.
The demo email and inbox key belong in the designated private review fields.

## Physical-device recording storyboard

Record the date, iPhone model, iOS version, installed app version and build,
distribution channel, loaded update ID/runtime and matching backend. Verify
the OS is the latest supported for the intended demonstration. Use private
synthetic content and expressly authorized disposable normal identities.
Confirm deletion scope and preserve affected data before using the deletion
flow. Hide inbox credentials and active codes during capture.

| Scene                            | Action and evidence to show                                                                                                                                                                                                              |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Launch and registration          | Start at the device Home Screen and launch Groupi. Enter a new disposable email address via the ordinary email-code flow. Show successful registration, any onboarding, and arrival in the app.                                          |
| Existing account sign-in         | Sign out and sign back in through the normal email-code flow. Verify reviewer inbox access separately against the actual hosted deployment, using the private runbook.                                                                   |
| Event planning and participation | Open or create a synthetic Event, show invitation and date poll or RSVP, then open an Event post and its replies. Use prearranged synthetic identities if demonstrating a second role or receiving an invitation.                        |
| Reporting                        | From a synthetic post by another user, open the menu, choose **Report Post**, select a reason and show the actual result. Record the available outcome on the submitted build.                                                           |
| Blocking                         | Open the other synthetic user's profile, choose **Block User** and confirm. Show the resulting control or blocked state and confirm observed effects. Limit the description to those effects.                                            |
| Paid features, if enabled        | Show where to find every relevant paid surface and how access is obtained in the submitted configuration. Use only the owner-authorized review setup. Record the owner's confirmation if this scene does not apply.                      |
| Account deletion                 | While signed in as the authorized disposable identity, open **Settings → Account → Delete Account**. Show confirmation, return to sign-in and the observed post-deletion result. Preserve the separate reviewer account and its samples. |

Record observed assistive-technology behavior separately on the same physical
device. Mark any failed or unavailable step with its evidence and actual
outcome. No physical recording, assistive-technology observation or hosted
reviewer sign-in has been performed for this package.

## Source-supported service inventory

| Service                                                      | Supported source claim                                                                                                                                                                                                                                                                                                | Confirmation for review                                                                                                              |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Convex                                                       | The native app configures its Convex client for real-time app data. Convex also hosts Groupi's authentication and private reviewer inbox. [Mobile client](../packages/mobile/src/lib/convex.ts), [authentication](../convex/auth.ts), [reviewer access](./app-review-access.md)                                       | Verify the submitted binary/update target, deployed backend and live inbox.                                                          |
| Better Auth                                                  | Authentication library integrated in the Convex backend. It provides email-code sign-in and supports passkeys. [Authentication](../convex/auth.ts)                                                                                                                                                                    | Describe it as authentication software running on the backend. Confirm methods visible in the submitted build.                       |
| Resend                                                       | Backend integration for ordinary sign-in emails, invitations and notification email when configured. The dedicated review account's code follows the private inbox flow. [Authentication](../convex/auth.ts), [invitations](../convex/invites/actions.ts), [notifications](../convex/notifications/actions.ts)        | Confirm production sender, enabled email paths and delivery.                                                                         |
| Expo Push Service and Apple Push Notification service (APNs) | Native builds configure push notifications and the backend sends through the Expo server SDK. The iOS delivery path uses APNs. [Mobile configuration](../packages/mobile/app.config.ts), [push sender](../convex/pushNotifications/actions.ts), [iOS entitlements](../packages/mobile/ios/Groupi/Groupi.entitlements) | Verify build-specific iOS configuration and device delivery if included in the response.                                             |
| Expo EAS Update                                              | The mobile configuration sets an Expo-hosted update URL. [Mobile configuration](../packages/mobile/app.config.ts)                                                                                                                                                                                                     | Verify the update channel, loaded update ID and runtime alongside the binary under review.                                           |
| Google Maps directions                                       | Current mobile source opens a Google Maps directions link from an Event's location. [Mobile Event header](../packages/mobile/src/components/events/event-header.tsx), [directions URL](../packages/shared/src/utils/event-directions.ts)                                                                              | Confirm whether this outbound link is available in the submitted build before including it.                                          |
| Google and Discord                                           | Optional OAuth providers configured in source. Discord also has separate, conditional Group connection and notification features in the current source. [Authentication](../convex/auth.ts), [Discord provider](../convex/groupDiscord/provider.ts), [Discord notifications](../convex/notifications/discordDm.ts)    | Verify which providers and integration surfaces are exposed and enabled for the submitted build. The reviewer flow uses email codes. |

Inventory entries describe wiring in the inspected revision. Confirm any other
active services from the actual build and deployment. Dependency declarations,
Android-only setup and later web or mobile features alone do not establish
what the reviewed iOS build uses.

## Source verification

The source capability checks are the mounted native sign-in, Event detail,
post menu and account responsibility tests, plus the Convex reviewer inbox,
account deletion, reporting and blocking regression tests. They exercise
source contracts, including synthetic fixtures. Use the test results as
support for the source claims and the checklist for release evidence.
See also [mobile store readiness](./mobile-store-readiness.md) for historical
build checks and prior release blockers.
