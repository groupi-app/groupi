# Simplify Groups and unify Group and Event feeds

## Problem Statement

People open Groups to find their community, see what is happening, and take the next action available to them. The directory puts invitations below the membership list. Group home competes for attention with separate action menus, content links, a full member roster, and settings. Visitors and applicants can see multiple admission actions or sections at once. Members have to guess which page contains a poll, form, or list even though these items serve the same participation journey as posts.

Event detail is a useful visual reference, but it has some of the same content fragmentation. The Group and Event post feeds already render interactive polls in a separate block with its own pagination. Group settings also diverge from Event settings. Group Discord setup exposes platform IDs where the user expects to choose a server and channel by name.

## Solution

Use the Events directory, Event detail, and Event settings as the design references. Make the Group directory a predictable starting point, put the next action first for each access state, and give both Group and Event pages a single feed for posts, polls, forms, and lists. Use a compact member preview and a quiet list of upcoming events on Group home. Put Discord under Group Add-ons and guide managers from account linking to server and channel selection.

Deliver the same journeys on web and native mobile using each platform's established navigation, dialogs, sheets, and accessibility conventions. Complete and validate the web work first, then validate the native equivalent before closing the specification.

## User Stories

1. As a returning member, I want the Groups directory to open to **Your groups**, so that I can reach my community quickly.
2. As an invitee, I want a visible pending count on **Invited**, so that I know when there is an invitation I can act on.
3. As an invitee following a link, I want to return to the relevant invitation after signing in, so that I can respond directly.
4. As an invitee, I want to accept or decline the invitation, so that I can decide whether to become a member.
5. As an invitee whose invitation became unavailable, I want to see its status without an unusable action, so that I know where I stand.
6. As someone starting a community, I want one **Create group** action in **Your groups**, so that I can start even when the list is empty.
7. As someone with many groups or invitations, I want to keep browsing, so that older entries remain reachable.
8. As a visitor, I want to see the available Group identity and the applicable sign-in or admission action, so that I know where I am and what I can do.
9. As someone eligible to apply, I want to open the existing application from **Apply to join**, so that I know when I am submitting information for admission.
10. As an applicant, I want to see that my application is pending, so that I know it reached the reviewers.
11. As an applicant, I want to edit or withdraw when allowed, so that I can correct my submission or change my mind.
12. As an applicant who also received an actionable invitation, I want the invitation to take priority, so that my immediate option is clear.
13. As an approved applicant, I want the approval link to open Group home, so that I can begin participating.
14. As a newly admitted member with required onboarding, I want **Finish onboarding** to be my main next step, so that I can unlock Group content.
15. As a member with optional or completed onboarding, I want to go straight to Group home and find the questionnaire in **Your membership** when I need it.
16. As someone whose Group access changed, I want an unavailable state and a route back, so that I can recover without seeing restricted information.
17. As a returning member, I want a compact Members preview below the Group header, so that I can see who is there at a glance.
18. As a member looking for someone, I want **View all members** to open the full roster, so that I can find people beyond the preview.
19. As a member planning my time, I want upcoming shared events in the first full section, so that I can quickly see what is happening.
20. As a member looking at a shared event, I want its title, date or scheduling status, and available location in one card, so that I can decide whether to open it.
21. As someone opening a shared event, I want the usual Event experience to determine what I can see and do, so that RSVP, joining, and applications behave consistently.
22. As someone allowed to create a Group event, I want **Create event** to open the standard wizard with the Group audience already set, so that I can use the same options I know from Events.
23. As an authorized organizer or Group manager, I want **Stop sharing** and a confirmation that explains its effect, so that I can change Group access deliberately.
24. As someone who has already joined an Event, I want my RSVP and independent Event access to survive a Group sharing or membership change, so that my plans remain intact.
25. As a member looking for an update, I want posts, polls, forms, and lists in one feed, so that I can find what was shared without choosing a separate content page.
26. As a participant, I want to vote from a poll card, so that a quick response needs no extra navigation.
27. As someone responding to a form or contributing to a list, I want to start from the feed card and use the full item when needed, so that both quick and longer tasks are practical.
28. As a creator, I want a single **New** menu with available content types, so that I can share what I am allowed to create from the feed.
29. As a creator, I want a newly created visible item to appear in the feed automatically, so that I do not need a second publishing step.
30. As a returning reader, I want pinned items at the top and recent items in one newest-first order, so that I can find both recurring and new activity.
31. As someone reviewing older content, I want one **Load more** control, so that I can continue through the combined feed without managing separate lists.
32. As an authorized manager, I want to pin or unpin any feed card type using the same rules, so that a recurring list or important form can stay easy to find.
33. As a feed reader, I want to see a pinned card once, so that it is clear which item I have already read or acted on.
34. As a manager with three pins already in use, I want clear feedback when I try to pin a fourth, so that I can intentionally choose what to unpin.
35. As someone with a saved content link or notification, I want it to continue opening the relevant item or destination, so that my existing entry points remain useful.
36. As an owner or moderator, I want the same Group home as a member and a direct **Review applications** route when work is waiting, so that I can switch between participating and managing.
37. As a Group member, I want sharing and membership options in one header menu, so that I know where to look for occasional actions.
38. As a member who decides to leave, I want to find **Leave group** under **Your membership** and confirm it, so that I understand the impact before leaving.
39. As a manager using desktop web, I want settings categories beside the selected section like Event settings, so that I can switch quickly.
40. As a manager using a narrow screen or the mobile app, I want settings categories and section screens with a clear way back, so that navigation fits the screen.
41. As a Group manager, I want Discord in **Add-ons**, so that its settings are easy to find with the other extensions.
42. As a manager with no linked Discord account, I want **Link Discord** first, so that I know the prerequisite to choosing a server.
43. As a manager with Discord connected, I want to select an eligible server by name, so that I can recognize the server I manage.
44. As a manager who chose a server, I want a list of valid channels by name for that server, so that I can complete setup without copying an ID.
45. As someone managing an existing Discord connection, I want its selected server, channel, and role to remain recognizable and editable, so that the new setup can be adopted safely.
46. As someone using a keyboard, screen reader, or touch, I want named controls, visible focus, and dialogs that return me to a useful place, so that I can complete the same journey.
47. As a member switching between web and native, I want the same meaningful sections and decisions available on both, so that I do not have to relearn the workflow.
48. As someone using the app when a request fails, I want clear status, recovery, and retained inputs where applicable, so that I can continue.

## Implementation Decisions

- Directory defaults to **Your groups** and shows **Invited** with a count of actionable pending invitations. Preserve its tab and direct invitation destination through navigation and sign-in. Keep loading, empty, and paginated journeys distinct.
- Show one admission action or waiting status at a time. An actionable invitation takes priority over a pending application. A current member can open Group home. Preserve existing admission policy and keep permitted application edits, withdrawals, prior outcomes, and Group questionnaire records reachable.
- Group home order is identity and header actions, compact **Members** preview, **Upcoming events**, then **Feed**. Required onboarding takes priority over restricted sections. Use the Event attendee preview as the visual model for Members. Full roster, role management, and moderation remain available under the existing Group permissions.
- Use existing Event preview and participation routes to open shared events. Group access, Event admission, Event membership, and RSVP remain independent. **Stop sharing** affects access granted solely through that Group and requires confirmation. **Leave group** acts on the current person's membership and remains in **Your membership** with confirmation.
- Keep one header menu with Group settings when permitted, membership, and Group link actions. Show **Review applications** only to authorized reviewers with pending work. Preserve current notification deep links.
- Reuse the standard Event wizard with explicit Group context and server-verified create permission. Use the existing atomic Event and audience creation operation. Retain ordinary Event creation, draft recovery, and a path for Group events whose date is undecided.
- Implement one chronological, paginated feed per Group or Event. Keep current post and tool records as source material so existing data appears in the combined feed. Server authorization gates feed reads and writes by scope, membership, required onboarding, and tool availability. Do not expose private responses, votes, entries, or results through feed cards.
- Feed publication follows successful creation and existing visibility. Routine interaction happens from the card, with direct item views available for longer work, saved links, results, and settings. Only one **New** menu and one continuation control appear in each feed. Preserve separate Event planning features that have their own lifecycle.
- Every persistent post, poll, form, and list card supports pinning for authorized managers. Three pins share one limit inside a Group or Event. Preserve legacy post pins, show newest pins first, deduplicate them from the main order, and handle stale writes and concurrent attempts transactionally.
- Group Add-ons settings are accessible through the Event-style responsive settings layout. Put Discord and management links for applicable content features there. Keep old Discord links working.
- Discord setup progresses from account link to permitted server selection to an eligible channel list. Refresh the available options for the selected server, clear a previous channel selection when the server changes, and handle empty, loading, and provider failure states. Preserve saved settings and existing-role adoption. Revalidate eligibility and permissions on the server.
- Web uses existing semantic tokens, shared cards, menus, dialogs, and responsive settings patterns. Native uses the platform's established feed, navigation, settings, and sheet/confirmation patterns with equivalent actions and permissions.

## Testing Decisions

Test what a person can see, do, and recover from at the highest existing seam. Use consuming-route tests and browser/device journeys for navigation, focus, app state, meaningful composition, and user-visible outcomes. Use Convex integration tests where the result is a persisted write or access decision. Use a dedicated Discord setup smoke test to exercise real server and channel discovery with a linked account in a safe test guild.

| Seam                                    | Coverage                                                                                                                                                                                                                                                           | Evidence required to close                                                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop and narrow web browser journeys | Directory tabs and counts, application and invitation precedence, sign-in return, onboarding, Group home hierarchy, Event card and confirmation, one mixed feed on both page types, pinnable card actions, settings layout, keyboard focus and cancellation        | Execute journeys in both widths and record browser or test output. Identify fixture boundaries in the result.                                        |
| Native mobile journeys                  | Equivalent directory, Group home, Event creation, mixed feeds, membership and settings navigation, and Discord setup on native. Verify touch, screen-reader labels, cancellation, and deep-link return.                                                            | Run focused native tests and rendered simulator/device journeys. Distinguish platforms actually exercised.                                           |
| Convex integration                      | Existing items and pins, newest-first pagination across item types, same-time/page-boundary items, scope isolation, disabled kinds, onboarding, separate Event access, cross-type cap, concurrent/stale pin writes, admission and Event creation permission checks | Pass existing Group/Event suites plus the mixed-feed regression tests against real consuming functions in the integration test harness.              |
| Discord setup                           | Unlinked and linked states, no usable servers, server change, named eligible channels, saved options, rejected privilege, provider error and retry                                                                                                                 | Pass the component/provider-fixture tests and perform a separate live smoke check in a test guild. Record live check separately from mocked results. |
| Integration branch                      | Full lint, type, format and contract checks, relevant web and native suites, no known regressions                                                                                                                                                                  | Record commands, pass/fail results, and any environmental blocker in the handoff.                                                                    |

Existing test seams include Group invitations and questionnaires, Event preview and creation, Convex post controls, Group audience tests, Event content tests, post-control browser fixtures, native group and event screen tests, and Discord provider fixtures.

## Out of Scope

- Changes to who can join a Group or Event, visibility rules, RSVP semantics, tool response privacy, or notification subscription policy.
- Rebuilding the Events directory, redesigning native navigation outside these journeys, or moving Event planning add-ons into the shared content feed.
- Bulk migrations of historical content, deleting existing item URLs, or changing Discord provider credentials and production guild configuration.

## Further Notes

This is the Groups structural follow-through from #420. The Group-specific creation entry delivered by #465 remains the handoff to the standard wizard. The agreed journey predates implementation, so this spec includes both existing work and remaining acceptance checks.

### Delivery and validation tracker

The tasks below form one integration graph. The Group and Event UI use the shared feed contract. Responsive settings and Discord selection can progress independently. Native contracts use the same server authorization and feed API. Validation follows each slice and is repeated at integration.

| Workstream                                                    | Depends on                                      | Integration state                                             |
| ------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------- |
| Groups directory, admission, membership and Group home on web | Existing Group and Event routes                 | Integrated and covered by consuming-route tests               |
| Standard Group Event creation on web and mobile               | Existing Event wizards and atomic Group sharing | Integrated and covered by both route suites                   |
| Shared feed and cross-type pinning                            | Existing post and tool contracts                | Integrated and passed Convex tests                            |
| Group and Event feed integration on both platforms            | Shared feed                                     | Integrated, including browser fixture coverage for web        |
| Group settings and staged Discord setup on both platforms     | Existing settings and Discord provider          | Integrated and passed consuming UI and provider-fixture tests |
| Native Group directory, home and admission                    | Shared feed and native routes                   | Integrated and covered by native consuming tests              |
| Authenticated desktop and narrow browser checks               | Branch preview and isolated Convex fixtures     | Desktop and narrow feed journeys passed                       |
| Native iOS and Android device journeys                        | A working simulator or Expo Maestro runner      | Open, Expo rejected Maestro jobs on the current plan          |
| Live Discord smoke check                                      | Preview OAuth setup and a dedicated test guild  | Open, the branch preview lacks Discord configuration          |

### Validation record

- `pnpm check` passed across the integration branch, including lint, type
  checking, formatting, SDK freshness, and 843 Convex query/mutation contracts.
- The full web suite passed 1,678 tests. Focused tests passed after the final
  type-only fixture corrections.
- The full native suite passed 708 tests. It exercises the consuming routes and
  renderer with local data and provider boundaries.
- The full Convex suite passed 1,403 tests with localhost HTTP enabled,
  including the Discord provider fixtures and current ACL checks.
- The browser fixture passed at 1,440, 320, 375, and 390 px. It exercises real
  feed/card components, responsive actions, pin ordering, and focus with
  synthetic access and mutations. It does not validate an authenticated
  deployed journey.
- Standard Convex codegen passed in dry-run mode against the isolated branch
  preview. The release changeset records minor bumps for Convex, web, and mobile.
- The authenticated Chromium journeys passed at desktop and narrow widths against
  the deployed preview.
  It covers creation, feed discovery, and persistence of posts, polls, forms,
  and lists in an Event and a Group, plus preservation of the separate Event
  bring-list add-on. The fixture retired its records and accounts after each run.
- The native suites cover the consuming routes. The contracted iOS and Android
  device journeys still need a working simulator or an Expo account that can
  run the Maestro workflow. The temporary Expo and Convex preview settings
  were removed and cleanup was verified.
- Discord component and provider-fixture tests passed. The live account-link,
  server, and channel check needs Discord OAuth configuration for this preview
  and a dedicated test guild.
